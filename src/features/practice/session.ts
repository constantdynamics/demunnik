/**
 * The practice session controller (briefing §6): one unit (phrase, pair,
 * section or song), one line, one mode. Framework-agnostic: React subscribes
 * through useSyncExternalStore; the note lane reads live data via getters.
 *
 *  oefen:    voorbeeld → met steun → vervagend → zonder → beheerst (N× Raak)
 *  doorloop: one run, then an overview per phrase
 *  vrij:     melody (and accompaniment) only, consonance/zuiver/eigen lijn
 *
 * Driestemmig (D35): with `cfg.trio` you sing one trio part; the app sings the
 * anchor voice (melody bus) and the third voice (third bus, one live switch).
 * A new trio voice starts with the whole trio as a listening example, and a take
 * only counts towards mastery when the third voice sounded for all of it.
 */
import { audio } from '../../audio/engine';
import { mic, type LiveFrame } from '../../audio/mic';
import { Sequencer } from '../../audio/sequencer';
import { arrange } from '../../domain/arrange';
import { phrasesFor } from '../../domain/phrasing';
import { applyAttempt, newProgress, progressKey } from '../../domain/progress';
import {
  liveFreeClass,
  scoreFree,
  scoreTake,
  type FreeResult,
  type NoteResult,
} from '../../domain/scoring';
import type { SongView, Unit } from '../../domain/songview';
import { hzToMidi, parseChord } from '../../domain/theory';
import { notesInSpan, timeChords, timeNotes } from '../../domain/timeline';
import { chooseFreeTip, chooseTip, PAUSE_HINT, type Tip } from '../../domain/tips';
import { intervalFamilyShare } from '../../domain/harmony';
import { anchorPart, PART_NAME, thirdPart, type Trio } from '../../domain/trio';
import type {
  HarmonyLine,
  Mode,
  Note,
  OtherVoice,
  Progress,
  ScoreBreakdown,
  ScoringInput,
  Settings,
  Take,
  TrioPart,
  Verdict,
  VoiceProfile,
} from '../../domain/types';
import { clock, dayKey, uid } from '../../lib/clock';
import { micProblemText } from '../../lib/platform';
import { speakTip, stopSpeaking } from '../../lib/speak';
import { progressRepo, takeRepo } from '../../store/repos';
import type { VoicePoint } from '../../components/NoteLane';

export type Phase =
  | 'klaar'
  | 'voorbeeld'
  | 'aftellen'
  | 'zingen'
  | 'beoordelen'
  | 'oordeel'
  | 'pauze'
  | 'beheerst'
  | 'overzicht'
  | 'fout';

export interface PhraseOverview {
  index: number;
  sectionId: string;
  label: string;
  verdict: Verdict;
  total: number;
  unitKey: string;
}

export interface AttemptResult {
  verdict: Verdict;
  score: ScoreBreakdown;
  tip: Tip;
  takeId: string | null;
  change: 'zachter' | 'luider' | 'gelijk' | 'beheerst';
  notes: NoteResult[];
  free?: FreeResult;
  message?: string;
}

export interface SessionState {
  phase: Phase;
  attempt: number;
  progress: Progress | null;
  support: number;
  result: AttemptResult | null;
  overview: PhraseOverview[] | null;
  countIn: number | null;
  error: string | null;
  autoNextAt: number | null;
  demoLeft: number;
  /** extra (D35): the switch of the third trio voice; session only, never in the URL. */
  thirdOn: boolean;
  /**
   * extra (D35): the third voice is heard: switched on and its volume at least
   * THIRD_SILENT_BELOW (always in speaker mode, where nothing sounds while you
   * sing). This, not the switch alone, decides the mastery rule,
   * Take.trio.thirdOn, the lane label and the switch's state.
   */
  thirdHeard: boolean;
  /**
   * extra (D36): your own line switched off during the current listening example
   * (the volume panel). Only for that example; every example starts with it on.
   */
  demoLineOff: boolean;
}

/**
 * Below this volume the third voice counts as off (D35): the "Derde stem" slider
 * goes down to 0 and must not be a second, unguarded way to silence it.
 */
export const THIRD_SILENT_BELOW = 0.05;

/** The default of the "Derde stem" slider (DEFAULT_SETTINGS.volumes.third). */
const THIRD_DEFAULT_VOLUME = 0.7;

const thirdVolume = (settings: Settings) => settings.volumes.third ?? THIRD_DEFAULT_VOLUME;

/** extra (D35): the trio part you sing; `line` is then `trio.parts[part]`. */
export interface SessionTrio {
  trio: Trio;
  part: TrioPart;
}

export interface SessionConfig {
  view: SongView;
  line: HarmonyLine | null;
  unit: Unit;
  mode: Mode;
  settings: Settings;
  profile: VoiceProfile;
  tempo: number;
  level: number;
  songIdForProgress?: string; // warm-ups use their own id
  trio?: SessionTrio; // extra (D35): practising one part of a trio
}

const PREROLL = 0.35;
const POSTROLL = 0.35;
const AUTO_NEXT_MS = 3200;

// Pause hint (§2.9): voiced singing time in this app session. A break of 15 minutes resets it.
let sessionSingingMs = 0;
let pauseHintShown = false;
let lastSungAt = 0;
const BREAK_RESETS_MS = 15 * 60000;

function countSinging(ms: number) {
  const now = Date.now();
  if (lastSungAt && now - lastSungAt > BREAK_RESETS_MS) {
    sessionSingingMs = 0;
    pauseHintShown = false;
  }
  lastSungAt = now;
  sessionSingingMs += ms;
}

/**
 * Whether the third trio voice counts as heard with this switch and these settings
 * (D35). In speaker mode no other voice sounds while you sing and there is no
 * switch, so neither the switch nor the slider can take a take out of mastery.
 */
function audibleThird(settings: Settings, on: boolean): boolean {
  if (settings.outputType === 'speaker') return true;
  return on && thirdVolume(settings) >= THIRD_SILENT_BELOW - 1e-9;
}

export class PracticeSession {
  private listeners = new Set<() => void>();
  private seq = new Sequencer();
  private state: SessionState;
  private cfg: SessionConfig;
  private recId: string | null = null;
  private autoTimer: ReturnType<typeof setTimeout> | null = null;
  private countTimer: ReturnType<typeof setInterval> | null = null;
  private unsubFrames: (() => void) | null = null;
  private disposed = false;
  private runToken = 0;
  private starting = false;
  private unsubEnv: (() => void) | null = null;
  /** The third trio voice was silent for part of the current take (D35). */
  private thirdOffThisTake = false;
  /**
   * Live support (D36): the loudest support level while you sang this take (the
   * level at the start of the unit, then the highest it reached), and whether you
   * changed it while singing. That attempt then keeps your level (no automatic step).
   */
  private supportPeak = 0;
  private supportTouched = false;
  /** Speaker mode: the support level changed while you sang, for the next attempt (D36). */
  private supportLate = false;
  /** The support level when you first changed it while singing (D36); for the tip. */
  private supportAtTouch = 0;
  /** The support level to bring back when your voice is switched on again (D36). */
  private helpBefore: number | null = null;
  /** The example raised a third voice the slider had turned down to "off" (D35). */
  private demoThirdRaised = false;
  /** The melody moved along with a written line (D37), computed once per view. */
  private shiftedMelody: { by: number; from: Note[]; notes: Note[] } | null = null;
  // Live timing (context seconds).
  private startAt = 0;
  private unitStart = 0;
  /** Live voice points in unit ms (latency-corrected). */
  voice: VoicePoint[] = [];
  lastVoice: VoicePoint[] = [];

  constructor(cfg: SessionConfig) {
    this.cfg = cfg;
    this.state = {
      phase: 'klaar',
      attempt: 0,
      progress: null,
      support:
        cfg.mode === 'oefen' || cfg.mode === 'opwarmen' ? (cfg.settings.supportSteps[0] ?? 1) : 0,
      result: null,
      overview: null,
      countIn: null,
      error: null,
      autoNextAt: null,
      demoLeft: cfg.mode === 'oefen' || cfg.mode === 'opwarmen' ? cfg.settings.demoCount : 0,
      thirdOn: true,
      thirdHeard: audibleThird(cfg.settings, true),
      demoLineOff: false,
    };
    void this.loadProgress();
    this.watchEnvironment();
  }

  /** Pause when the page is hidden or the system interrupts audio (call, lock screen, Siri). */
  private watchEnvironment() {
    const busy = () => this.isActive() || this.autoTimer !== null;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && busy()) this.pause();
    };
    document.addEventListener('visibilitychange', onVisibility);
    const offAudio = audio.onState((state) => {
      if (state !== 'running' && busy()) this.pause();
    });
    this.unsubEnv = () => {
      document.removeEventListener('visibilitychange', onVisibility);
      offAudio();
    };
  }

  isActive(): boolean {
    const p = this.state.phase;
    return p === 'voorbeeld' || p === 'aftellen' || p === 'zingen' || p === 'beoordelen';
  }

  // ------------------------------------------------------------ store API
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getState = () => this.state;
  private set(p: Partial<SessionState>) {
    if (this.disposed) return;
    this.state = { ...this.state, ...p };
    this.listeners.forEach((l) => l());
  }

  get config(): SessionConfig {
    return this.cfg;
  }

  get latencyMs(): number {
    return this.cfg.profile.latencyMs[this.cfg.settings.outputType] ?? 60;
  }

  /** Unit time (ms) of what the singer hears right now. */
  playheadMs(): number {
    if (!this.startAt) return 0;
    const outLat = audio.outputLatency();
    return (audio.now() - outLat - (this.startAt + this.unitStart)) * 1000;
  }

  get unitLengthMs(): number {
    const { unit, view, tempo } = this.cfg;
    return (unit.span.end - unit.span.start) * (60000 / (view.song.bpm * tempo));
  }

  get speakerMode(): boolean {
    return this.cfg.settings.outputType === 'speaker';
  }

  private progressId(): string {
    return this.cfg.songIdForProgress ?? this.cfg.view.song.id;
  }

  private async loadProgress() {
    if (!this.cfg.line || this.cfg.mode === 'vrij') return;
    const key = progressKey(
      this.progressId(),
      this.cfg.unit.sectionId,
      this.cfg.unit.key,
      this.cfg.line.id,
    );
    const p =
      (await progressRepo.get(key)) ??
      newProgress(
        this.progressId(),
        this.cfg.unit.sectionId,
        this.cfg.unit.key,
        this.cfg.line.id,
        this.cfg.settings.supportSteps,
      );
    const support = this.cfg.mode === 'doorloop' ? 0 : p.support;
    // A trio voice you have never sung starts with the whole trio as an example
    // (D35), also when the listening examples are switched off.
    const firstTrio =
      !!this.cfg.trio &&
      this.cfg.mode === 'oefen' &&
      !((p.attempts ?? 0) > 0) &&
      this.state.phase === 'klaar';
    this.set({
      progress: p,
      support,
      ...(firstTrio ? { demoLeft: Math.max(this.state.demoLeft, 1) } : {}),
    });
  }

  // ------------------------------------------------------------ material
  /** The melody as it sounds here: in a trio shifted by `melodyShift` (D32). */
  melodyNotes(): Note[] {
    if (this.cfg.trio) return this.cfg.trio.trio.parts.melodie.notes;
    // A written line that took the melody along an octave (D37).
    const shift = this.cfg.line?.melodyShift ?? 0;
    if (!shift) return this.cfg.view.melody;
    if (this.shiftedMelody?.by !== shift || this.shiftedMelody.from !== this.cfg.view.melody)
      this.shiftedMelody = {
        by: shift,
        from: this.cfg.view.melody,
        notes: this.cfg.view.melody.map((n) => ({ ...n, pitch: n.pitch + shift })),
      };
    return this.shiftedMelody.notes;
  }

  targetNotes() {
    if (!this.cfg.line) return [];
    return notesInSpan(this.cfg.line.notes, this.cfg.unit.span);
  }

  timedTarget() {
    const { view, unit, tempo } = this.cfg;
    // Borrow the syllable of the melody note sounding at each target note (for tips like "op *home*").
    const withLyrics = this.targetNotes().map((n) => {
      if (n.lyric) return n;
      const m = this.melodyNotes().find(
        (x) => x.start <= n.start + 1e-6 && x.start + x.dur > n.start + 1e-6,
      );
      return m?.lyric && Math.abs(m.start - n.start) < 1e-6 ? { ...n, lyric: m.lyric } : n;
    });
    return timeNotes(withLyrics, unit.span.start, view.song.bpm, tempo);
  }

  /** Any line of the song view, timed for this unit (dev and tests). */
  timedLine(id: string) {
    const { view, unit, tempo } = this.cfg;
    const line = view.lines.find((l) => l.id === id);
    return line
      ? timeNotes(notesInSpan(line.notes, unit.span), unit.span.start, view.song.bpm, tempo)
      : [];
  }

  timedMelody() {
    const { view, unit, tempo } = this.cfg;
    return timeNotes(
      notesInSpan(this.melodyNotes(), unit.span),
      unit.span.start,
      view.song.bpm,
      tempo,
    );
  }

  /**
   * The trio voices the app sings besides the melody, timed for this unit, high
   * to low: the other stem, or both stems when you sing the melody. Capture
   * counts against them whether the third voice sounds or not (D34). Empty
   * outside a trio.
   */
  timedOthers(): OtherVoice[] {
    return this.othersIn(this.cfg.unit.span);
  }

  private othersIn(span: { start: number; end: number }): OtherVoice[] {
    const t = this.cfg.trio;
    if (!t) return [];
    const { view, tempo } = this.cfg;
    return t.trio.order
      .filter((p) => p !== t.part && p !== 'melodie')
      .map((p) => ({
        part: p,
        name: PART_NAME[t.trio.voicing][p].toLowerCase(),
        notes: timeNotes(
          notesInSpan(t.trio.parts[p].notes, span),
          span.start,
          view.song.bpm,
          tempo,
        ),
      }));
  }

  timedChords() {
    const { view, unit, tempo } = this.cfg;
    return timeChords(view.chords, unit.span, view.song.bpm, tempo);
  }

  /** Pitch classes that fit right now (free mode bands): consonant with the melody and in the chord. */
  fittingPcs(ms: number): number[] {
    const c = this.timedChords().find((x) => x.startMs <= ms && x.endMs > ms);
    const m = this.timedMelody().find((x) => x.startMs <= ms && x.endMs > ms);
    const out: number[] = [];
    for (let pc = 0; pc < 12; pc++) {
      const iv = m ? (((pc - m.pitch) % 12) + 12) % 12 : 3;
      const consonant = [3, 4, 7, 8, 9].includes(iv);
      const inChord = c ? c.pcs.includes(pc) : true;
      if (consonant && inChord) out.push(pc);
    }
    return out.length ? out : (c?.pcs ?? []);
  }

  // ------------------------------------------------------------ control
  /** Sound unlocked and microphone open; false (with an error shown) when not possible. */
  private async ensureReady(): Promise<boolean> {
    const ok = await audio.unlock();
    if (!ok) {
      this.set({ phase: 'fout', error: 'Ik kan geen geluid afspelen. Tik nog eens op Start.' });
      return false;
    }
    const m = await mic.open();
    if (!m.ok) {
      this.set({
        phase: 'fout',
        error: micProblemText(
          m.error,
          m.error === 'geen-toestemming'
            ? 'Ik mag de microfoon niet gebruiken. Geef toestemming in je browser en probeer het opnieuw.'
            : m.error === 'geen-microfoon'
              ? 'Ik vind geen microfoon. Sluit er een aan of controleer je instellingen.'
              : 'De microfoon werkt niet in deze browser.',
        ),
      });
      return false;
    }
    this.applyVolumes();
    return true;
  }

  /** Prepare once per tap; double taps while preparing are ignored. */
  private async prepare(): Promise<boolean> {
    if (this.starting) return false;
    this.starting = true;
    try {
      return await this.ensureReady();
    } finally {
      this.starting = false;
    }
  }

  /** Start or continue (must be called from a tap). */
  async begin(): Promise<void> {
    this.clearTimers();
    if (!(await this.prepare())) return;
    if (this.state.demoLeft > 0) await this.demo();
    else await this.run();
  }

  /** Repeat (with a listening example if asked). Also from a tap: unlocks and opens first. */
  async again(withDemo = false): Promise<void> {
    this.runToken++; // ends any waiting demo or recording of the previous run
    this.clearTimers();
    this.seq.stop();
    stopSpeaking();
    if (this.recId) mic.cancel(this.recId);
    this.recId = null;
    if (!(await this.prepare())) return;
    if (withDemo) {
      this.set({ demoLeft: 1 });
      await this.demo();
    } else await this.run();
  }

  /** The automatic next attempt: only when audio is really running (else pause). */
  private autoNext(token: number) {
    if (this.state.phase !== 'oordeel' || token !== this.runToken || this.disposed) return;
    if (!audio.running || document.visibilityState === 'hidden') {
      this.pause();
      return;
    }
    void this.run();
  }

  applyVolumes() {
    const v = this.cfg.settings.volumes;
    audio.setVolume('melody', v.melody);
    this.applySupportBus();
    // The example keeps a third voice it had to raise (D35), unless you move that slider now.
    audio.setVolume(
      'third',
      this.state.phase === 'voorbeeld' && this.demoThirdRaised
        ? THIRD_DEFAULT_VOLUME
        : thirdVolume(this.cfg.settings),
    );
    audio.setVolume('accomp', v.accomp);
    audio.setVolume('click', v.click);
    audio.setVolume('cue', v.cue);
    audio.setVolume('master', v.master);
  }

  /**
   * The support bus (D36): your line is scheduled at full strength in every run and
   * example, and this bus gain makes it as loud as it should be right now, so the
   * volume panel can change it while it sounds. Example: the "Steunstem" volume (or
   * silent when you switched your line off for this example). Count-in and singing:
   * that volume times the support level. Otherwise: the volume.
   */
  private supportBusGain(): number {
    const base = this.cfg.settings.volumes.support;
    const phase = this.state.phase;
    if (phase === 'voorbeeld') return this.state.demoLineOff ? 0 : base;
    if (phase === 'aftellen' || phase === 'zingen') return base * this.state.support;
    return base;
  }

  private applySupportBus() {
    audio.setVolume('support', this.supportBusGain());
  }

  updateConfig(p: Partial<SessionConfig>) {
    if (
      p.settings &&
      p.settings.volumes.third !== this.cfg.settings.volumes.third &&
      this.state.phase === 'voorbeeld'
    )
      this.demoThirdRaised = false;
    this.cfg = { ...this.cfg, ...p };
    if (p.settings) this.applyVolumes();
    // The "Derde stem" slider: turned down below THIRD_SILENT_BELOW counts as off (D35).
    if (this.cfg.trio) {
      const heard = audibleThird(this.cfg.settings, this.state.thirdOn);
      if (heard !== this.state.thirdHeard) {
        this.markThird(heard);
        this.set({ thirdHeard: heard });
      }
    }
  }

  pause() {
    this.runToken++;
    this.clearTimers();
    this.seq.stop();
    stopSpeaking();
    if (this.recId) mic.cancel(this.recId);
    this.recId = null;
    // An example stopped halfway may have raised the third voice (demo).
    if (this.cfg.trio) audio.setVolume('third', thirdVolume(this.cfg.settings));
    this.demoThirdRaised = false;
    this.set({ phase: 'pauze', countIn: null, autoNextAt: null, demoLineOff: false });
    this.applySupportBus();
  }

  /**
   * Settings or another dialog opened: a running attempt pauses, a pending
   * automatic next attempt is cancelled (the verdict stays on screen).
   */
  hold() {
    if (this.isActive()) {
      this.pause();
      return;
    }
    if (this.autoTimer !== null) {
      this.clearTimers();
      this.set({ autoNextAt: null });
    }
  }

  /**
   * Change the support voice by hand. Stored in the progress, and raising it
   * resets the streak: mastery only counts attempts without support (§4.3.2).
   */
  setSupport(v: number) {
    // Live (D36): before the unit start is heard, the level at the start of the unit
    // counts; while you sing, the loudest level counts and that attempt keeps your
    // level. In speaker mode nothing sounds while you sing: a change then is for the
    // next attempt.
    const phase = this.state.phase;
    if (phase === 'aftellen' || phase === 'zingen') {
      if (!this.unitHeard()) this.supportPeak = v;
      else if (this.speakerMode) this.supportLate ||= v !== this.state.support;
      else if (v !== this.state.support) {
        if (!this.supportTouched) this.supportAtTouch = this.state.support;
        this.supportTouched = true;
        this.supportPeak = Math.max(this.supportPeak, v);
      }
    }
    const p = this.state.progress;
    if (p && this.cfg.mode !== 'doorloop') {
      const next = { ...p, support: v, streak: v > 0 ? 0 : p.streak };
      this.set({ support: v, progress: next });
      void progressRepo.put(next);
    } else this.set({ support: v });
    this.applySupportBus();
  }

  /**
   * Your own line on or off (D36), the switch "Jouw stem" in the volume panel. In a
   * listening example it only silences your line in that example. Otherwise it is
   * the support level: off is 0 (you sing alone), on brings back the level from before
   * you switched it off, or the first support step. Switched on while you sing, that
   * attempt does not count towards mastery (the loudest level counts).
   */
  setOwnVoice(on: boolean) {
    if (!this.cfg.line || this.cfg.mode === 'vrij') return;
    if (this.state.phase === 'voorbeeld') {
      this.set({ demoLineOff: !on });
      this.applySupportBus();
      return;
    }
    if (on) {
      if (this.state.support > 0) return;
      const steps = this.cfg.settings.supportSteps;
      const v = this.helpBefore ?? steps.find((s) => s > 0) ?? 1;
      this.helpBefore = null;
      this.setSupport(v);
    } else if (this.state.support > 0) {
      this.helpBefore = this.state.support;
      this.setSupport(0);
    }
  }

  /**
   * Switch the third trio voice on or off (D35): the one handler for the
   * switch. A live bus mute; switched off while you sing, this take no longer
   * counts towards mastery. During the count-in the third voice is still silent,
   * so there only the state at the start of the unit counts.
   */
  setThird(on: boolean) {
    if (!this.cfg.trio) return;
    // The listening example always plays the whole trio; run() applies the switch.
    if (this.state.phase !== 'voorbeeld') audio.setMuted('third', !on);
    const heard = audibleThird(this.cfg.settings, on);
    this.markThird(heard);
    this.set({ thirdOn: on, thirdHeard: heard });
  }

  /**
   * The mastery rule (D35) for a change in whether the third voice is heard: in
   * the count-in only the state at the start of the unit counts; silent for any
   * moment while you sing, the take no longer counts.
   */
  private markThird(heard: boolean) {
    const phase = this.state.phase;
    if (phase !== 'aftellen' && phase !== 'zingen') return;
    if (!this.unitHeard()) this.thirdOffThisTake = !heard;
    else if (!heard) this.thirdOffThisTake = true;
  }

  /**
   * Whether the singer already hears the unit start (its first beat), on the same
   * clock as the playhead: the count-in rules apply until then (D35, D36). The
   * phase changes on the scheduling clock and would miss the output delay.
   */
  private unitHeard(): boolean {
    return this.startAt > 0 && this.playheadMs() >= 0;
  }

  dispose() {
    this.disposed = true;
    this.runToken++;
    this.clearTimers();
    this.seq.stop();
    stopSpeaking();
    if (this.recId) mic.cancel(this.recId);
    this.unsubFrames?.();
    this.unsubEnv?.();
    // The practice mix stays in practice (D36): listening, playback and the calibration
    // get every bus back at its plain volume, nothing muted.
    audio.neutral();
  }

  private clearTimers() {
    if (this.autoTimer) clearTimeout(this.autoTimer);
    this.autoTimer = null;
    if (this.countTimer) clearInterval(this.countTimer);
    this.countTimer = null;
  }

  private buildArrangement(kind: 'demo' | 'run') {
    const { view, unit, settings, tempo, trio } = this.cfg;
    const target = this.cfg.line?.notes ?? [];
    // Trio (D34): the anchor voice on the melody bus, the third voice on its own bus.
    const melody = trio
      ? trio.trio.parts[anchorPart(trio.trio, trio.part)].notes
      : this.melodyNotes();
    const third = trio ? trio.trio.parts[thirdPart(trio.trio, trio.part)].notes : undefined;
    const bar = view.song.meter[0] * (4 / view.song.meter[1]);
    const countInBeats = settings.countIn || kind === 'run' ? Math.max(2, Math.round(bar)) : 0;
    // Your line always at full strength; the support bus sets how loud it is now (D36).
    const support = this.cfg.mode === 'vrij' ? 0 : 1;
    return arrange({
      span: unit.span,
      melody,
      target,
      ...(third ? { third } : {}),
      chords: view.chords,
      meter: view.song.meter,
      bpm: view.song.bpm,
      tempo,
      countInBeats: settings.countIn ? countInBeats : 1,
      startNote:
        kind === 'run' && settings.startNote && this.cfg.mode !== 'vrij' && !!this.cfg.line,
      melodyOn: true,
      support,
      accompaniment: settings.accompaniment,
      click: false,
    });
  }

  private async demo(): Promise<void> {
    stopSpeaking();
    const token = ++this.runToken;
    const arr = this.buildArrangement('demo');
    const ctx = audio.ensure();
    // The listening example is the whole trio, whatever the switch says, and audible
    // with the slider turned down to "off" too (THIRD_SILENT_BELOW); run() restores it.
    if (this.cfg.trio) {
      audio.setMuted('third', false);
      this.demoThirdRaised = thirdVolume(this.cfg.settings) < THIRD_SILENT_BELOW - 1e-9;
      if (this.demoThirdRaised) audio.setVolume('third', THIRD_DEFAULT_VOLUME);
    }
    this.startAt = ctx.currentTime + 0.15;
    this.unitStart = arr.unitStart;
    this.voice = [];
    this.set({
      phase: 'voorbeeld',
      result: null,
      overview: null,
      autoNextAt: null,
      demoLineOff: false,
    });
    this.applySupportBus();
    this.startCountIn(arr.unitStart, arr.secPerBeat);
    this.seq.play(arr.events, this.startAt, { a4: this.cfg.settings.a4 });
    await waitUntil(this.startAt + arr.end + 0.4, () => token !== this.runToken || this.disposed);
    if (token !== this.runToken || this.disposed) return;
    this.set({ demoLeft: Math.max(0, this.state.demoLeft - 1) });
    if (this.state.demoLeft > 0) return this.demo();
    return this.run();
  }

  private startCountIn(unitStart: number, spb: number) {
    if (this.countTimer) clearInterval(this.countTimer);
    this.countTimer = setInterval(() => {
      const left = this.startAt + unitStart - audio.now();
      if (left <= 0.02) {
        if (this.countTimer) clearInterval(this.countTimer);
        this.countTimer = null;
        this.set({
          countIn: null,
          phase: this.state.phase === 'aftellen' ? 'zingen' : this.state.phase,
        });
        return;
      }
      const beats = Math.ceil(left / spb - 0.05);
      if (beats !== this.state.countIn) this.set({ countIn: beats });
    }, 40);
  }

  private async run() {
    stopSpeaking();
    const token = ++this.runToken;
    const arr = this.buildArrangement('run');
    const ctx = audio.ensure();
    const lat = this.latencyMs / 1000;
    if (this.cfg.trio) {
      this.demoThirdRaised = false;
      audio.setVolume('third', thirdVolume(this.cfg.settings));
      audio.setMuted('third', !this.state.thirdOn);
      this.thirdOffThisTake = !this.state.thirdHeard;
    }
    this.supportPeak = this.state.support;
    this.supportTouched = false;
    this.supportLate = false;
    this.startAt = ctx.currentTime + 0.2;
    this.unitStart = arr.unitStart;
    this.voice = [];
    const attempt = this.state.attempt + 1;
    this.set({
      phase: 'aftellen',
      attempt,
      result: null,
      overview: null,
      autoNextAt: null,
      demoLineOff: false,
    });
    this.applySupportBus();
    this.startCountIn(arr.unitStart, arr.secPerBeat);
    // Speaker mode: after the count-in everything stays silent (the microphone would hear it).
    const events = this.speakerMode
      ? arr.events.filter(
          (e) => e.t < arr.unitStart - 0.01 && (e.kind === 'click' || e.kind === 'cue'),
        )
      : arr.events;
    this.seq.play(events, this.startAt, { a4: this.cfg.settings.a4 });
    // Live voice for the lane.
    const origin = (this.startAt + arr.unitStart) * 1000 + this.latencyMs;
    this.unsubFrames?.();
    const toPoint = this.pointMaker(origin);
    this.unsubFrames = mic.onFrames((frames: LiveFrame[]) => {
      for (const f of frames) {
        const p = toPoint(f);
        if (p) this.voice.push(p);
      }
      if (this.voice.length > 8000) this.voice.splice(0, this.voice.length - 8000);
    });
    const recFrom = this.startAt + arr.unitStart - PREROLL + lat;
    const recTo = this.startAt + arr.end + POSTROLL + lat;
    const rec = mic.record(recFrom, recTo, this.startAt + arr.unitStart + lat);
    this.recId = rec.id;
    // Watchdog: if the recording never completes (audio suspended, device gone), stop cleanly.
    const timeoutMs = (recTo - audio.now()) * 1000 + 4000;
    const result = await Promise.race([
      rec.done,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ]);
    if (token !== this.runToken || this.disposed) return;
    this.recId = null;
    if (!result) {
      mic.cancel(rec.id);
      this.seq.stop();
      this.clearTimers();
      this.set({
        phase: 'fout',
        countIn: null,
        error: 'De opname liep vast. Tik op Opnieuw om verder te gaan.',
      });
      return;
    }
    // The result lane uses the recording's own frames (complete, also for a whole song).
    this.lastVoice = this.voicePoints(result.frames, origin);
    this.set({ phase: 'beoordelen', countIn: null });
    await this.evaluate(result.frames, result.wav, origin, attempt, token);
  }

  private scoringInput(): ScoringInput {
    const { view, settings } = this.cfg;
    return {
      target: this.timedTarget(),
      melody: this.timedMelody(),
      chords: this.timedChords(),
      tolerance: settings.tolerance,
      a4: settings.a4,
      keyTonic: view.key.tonic,
      keyMode: view.key.mode,
      ...(this.cfg.trio ? { others: this.timedOthers() } : {}),
    };
  }

  /**
   * Score, show the verdict at once (§6: within a second), then persist the
   * take and progress. A pause during this step wins: no phase change or
   * auto-continue happens when the run token changed.
   */
  private async evaluate(
    frames: LiveFrame[],
    wav: Blob,
    origin: number,
    attempt: number,
    token: number,
  ) {
    const { settings, mode, unit, view, line, trio } = this.cfg;
    // Your line is done: the support bus goes back to its plain volume (D36).
    this.applySupportBus();
    // Read now: a new attempt may start while this one is still being stored.
    const thirdOff = this.thirdOffThisTake;
    const thirdBackOn = this.state.thirdHeard;
    // The support that sounded (D36): the loudest level while you sang.
    const attemptSupport = this.supportPeak;
    // Changed by hand while singing: your level stands after this attempt.
    const supportTouched = this.supportTouched || this.supportLate;
    // Started without your voice and switched it on while singing: the tip says why
    // this Raak does not count.
    const ownVoiceRaised = this.supportTouched && this.supportAtTouch === 0 && attemptSupport > 0;
    const countsForMastery = (!trio || !thirdOff) && attemptSupport === 0;
    const track = frames.map((f) => ({
      t: Math.round(f.t - origin),
      hz: f.hz === null ? null : Math.round(f.hz * 100) / 100,
      clarity: Math.round(f.clarity * 100) / 100,
    }));
    const input = this.scoringInput();
    const now = clock.now();
    let result: AttemptResult;
    let progress = this.state.progress;
    let voicedRatio = 0;
    if (mode === 'vrij' || !line) {
      const free = scoreFree(
        track,
        input.melody,
        input.chords ?? [],
        settings.tolerance,
        settings.a4,
        this.unitLengthMs,
      );
      voicedRatio = free.voicedRatio;
      const tip = chooseFreeTip(free, attempt);
      result = {
        verdict: free.verdict,
        score: {
          total: free.total,
          pitch: free.zuiver,
          timing: 0,
          stability: 0,
          inTuneRatio: free.zuiver / 100,
          meanCents: 0,
          melodyCaptureRatio: 1 - free.eigenLijn / 100,
          consonanceRatio: free.passend / 100,
          ownLineRatio: free.eigenLijn / 100,
        },
        tip,
        takeId: null,
        change: 'gelijk',
        notes: [],
        free,
      };
    } else {
      const scored = scoreTake(track, input);
      voicedRatio = scored.voicedRatio;
      let change: AttemptResult['change'] = 'gelijk';
      if (progress && mode !== 'doorloop') {
        // The support level that actually sounded in this attempt counts.
        const out = applyAttempt(
          { ...progress, support: attemptSupport },
          scored.verdict,
          settings,
          scored.score.total,
          now.toISOString(),
          { countsForMastery },
        );
        progress = out.progress;
        change = out.change;
        // Changed by hand while singing (D36): your level stands, no automatic step.
        if (supportTouched) {
          progress = { ...progress, support: this.state.support };
          if (change !== 'beheerst') change = 'gelijk';
        }
      } else if (progress && mode === 'doorloop' && scored.verdict === 'raak') {
        progress = {
          ...progress,
          mastered: countsForMastery ? true : progress.mastered,
          lastAt: now.toISOString(),
          bestScore: Math.max(progress.bestScore ?? 0, scored.score.total),
        };
      }
      const tip = chooseTip(scored, {
        attempt,
        key: view.key,
        noteNames: settings.noteNames,
        kind: line.kind,
        intervalFamily: this.unitIntervalFamily().fam,
        intervalShare: this.unitIntervalFamily().share,
        tolerance: settings.tolerance,
        support: attemptSupport,
        streak: progress?.streak ?? 0,
        masteryStreak: settings.masteryStreak,
        mastered: change === 'beheerst',
        ...(ownVoiceRaised ? { ownVoiceRaised } : {}),
        ...(trio
          ? {
              voiceNames: PART_NAME[trio.trio.voicing],
              thirdOff: thirdOff
                ? PART_NAME[trio.trio.voicing][thirdPart(trio.trio, trio.part)]
                : undefined,
              // Off for a moment and on again now: the tip must not ask to switch it on.
              thirdBackOn,
            }
          : {}),
      });
      result = {
        verdict: scored.verdict,
        score: scored.score,
        tip,
        takeId: null,
        change,
        notes: scored.notes,
      };
    }
    countSinging(this.unitLengthMs * voicedRatio);
    if (!pauseHintShown && sessionSingingMs >= settings.pauseHintMinutes * 60000) {
      pauseHintShown = true;
      result.message = PAUSE_HINT;
    }
    if (token !== this.runToken || this.disposed) return;

    // 1. Show the verdict now.
    const heard = result.verdict !== 'niet-gehoord';
    const phase: Phase =
      mode === 'doorloop' ? 'overzicht' : result.change === 'beheerst' ? 'beheerst' : 'oordeel';
    // Never keep looping on silence (§2.9): after "niet gehoord" the singer taps to go on.
    const auto =
      heard &&
      settings.autoContinue &&
      phase === 'oordeel' &&
      (mode === 'oefen' || mode === 'opwarmen' || mode === 'vrij');
    const wait = AUTO_NEXT_MS + Math.min(2500, result.tip.text.length * 25);
    this.set({
      phase,
      result,
      progress,
      support: mode === 'doorloop' || !progress ? this.state.support : progress.support,
      overview: mode === 'doorloop' && line ? this.overview(track) : null,
      autoNextAt: auto ? Date.now() + wait : null,
    });
    if (settings.spokenTips) speakTip(result.tip.text);
    if (auto) {
      this.autoTimer = setTimeout(() => {
        this.autoTimer = null;
        this.autoNext(token);
      }, wait);
    }

    // 2. Persist (does not block the verdict).
    if (progress) await progressRepo.put(progress);
    if (!heard) return;
    const take: Take = {
      id: uid('take'),
      songId: this.progressId(),
      sectionId: unit.sectionId,
      phraseIndex: unit.phraseIndex,
      harmonyId: mode === 'vrij' ? undefined : line?.id,
      level: this.cfg.level,
      mode,
      support: attemptSupport,
      at: now.toISOString(),
      verdict: result.verdict,
      score: result.score,
      tipId: result.tip.id,
      tipText: result.tip.text,
      pitchTrack: track,
      audioRef: uid('audio'),
      bestOfDay: false,
      pinned: false,
      unitKey: unit.key,
      day: dayKey(now),
      scoring: input,
      tempo: this.cfg.tempo,
      transpose: view.song.transpose,
      durationMs: this.unitLengthMs,
      audioMime: 'audio/wav',
      latencyMs: this.latencyMs,
      audioStartMs: -PREROLL * 1000,
      attempt,
      ...(trio
        ? {
            trio: {
              voicing: trio.trio.voicing,
              part: trio.part,
              melodyShift: trio.trio.melodyShift,
              thirdOn: !thirdOff,
            },
          }
        : {}),
    };
    let saved: Partial<AttemptResult>;
    try {
      await takeRepo.add(take, wav);
      saved = { takeId: take.id };
    } catch {
      saved = { message: 'Je opname kon niet worden bewaard (opslag vol?).' };
    }
    // Attach to the result on screen, if it is still this attempt's result.
    if (this.state.result === result) this.set({ result: { ...result, ...saved } });
  }

  /**
   * Pitch frames → points for the lane (unit ms, latency-corrected). In free mode each
   * point is classified on a ~150 ms moving average, so vibrato does not flicker.
   */
  private pointMaker(origin: number): (f: LiveFrame) => VoicePoint | null {
    const melody = this.timedMelody();
    const chords = this.timedChords();
    const recent: number[] = [];
    return (f) => {
      const t = f.t - origin;
      if (t < -800) return null;
      const midi = f.hz ? hzToMidi(f.hz, this.cfg.settings.a4) : null;
      const p: VoicePoint = { t, midi };
      if (midi === null) recent.length = 0;
      else if (this.cfg.mode === 'vrij') {
        recent.push(midi);
        if (recent.length > 15) recent.shift();
        const avg = recent.reduce((a, b) => a + b, 0) / recent.length;
        const steady = Math.abs(avg - midi) < 0.6 ? avg : midi;
        const mel = melody.find((n) => n.startMs <= t && n.endMs > t);
        const ch = chords.find((c) => c.startMs <= t && c.endMs > t);
        const cls = liveFreeClass(steady, mel ? mel.pitch : null, ch, this.cfg.settings.tolerance);
        p.cls = cls.cls;
        p.inTune = cls.inTune;
      }
      return p;
    };
  }

  private voicePoints(frames: LiveFrame[], origin: number): VoicePoint[] {
    const toPoint = this.pointMaker(origin);
    return frames.map(toPoint).filter((p): p is VoicePoint => p !== null);
  }

  /** The interval family this unit of the line keeps against the melody, with its share. */
  private unitIntervalFamily(): { fam?: string; share: number } {
    const line = this.cfg.line;
    if (!line) return { share: 0 };
    const span = this.cfg.unit.span;
    return intervalFamilyShare(
      notesInSpan(line.notes, span),
      notesInSpan(this.melodyNotes(), span),
    );
  }

  /** Doorloop: score each phrase of the run separately. */
  private overview(track: { t: number; hz: number | null; clarity: number }[]): PhraseOverview[] {
    const { view, unit, settings, tempo, line } = this.cfg;
    if (!line) return [];
    const sections =
      unit.key === 'lied'
        ? view.song.sections
        : view.song.sections.filter((s) => s.id === unit.sectionId);
    const out: PhraseOverview[] = [];
    const mpb = 60000 / (view.song.bpm * tempo);
    for (const s of sections) {
      phrasesFor(view.song, s, settings.phraseLength).forEach((p, i) => {
        if (p.start < unit.span.start - 1e-6 || p.end > unit.span.end + 1e-6) return;
        const off = (p.start - unit.span.start) * mpb;
        const slice = track
          .filter((f) => f.t >= off - 400 && f.t <= (p.end - unit.span.start) * mpb + 400)
          .map((f) => ({ ...f, t: f.t - off }));
        const input: ScoringInput = {
          target: timeNotes(notesInSpan(line.notes, p), p.start, view.song.bpm, tempo),
          melody: timeNotes(notesInSpan(this.melodyNotes(), p), p.start, view.song.bpm, tempo),
          tolerance: settings.tolerance,
          a4: settings.a4,
          keyTonic: view.key.tonic,
          keyMode: view.key.mode,
          ...(this.cfg.trio ? { others: this.othersIn(p) } : {}),
        };
        const r = scoreTake(slice, input);
        out.push({
          index: i,
          sectionId: s.id,
          label: `${s.label} · frase ${i + 1}`,
          verdict: r.verdict,
          total: r.score.total,
          unitKey: `p${i}`,
        });
      });
    }
    return out;
  }

  /** Chord symbol sounding at a unit time (for the lane caption). */
  chordAtMs(ms: number): string | null {
    const c = this.timedChords().find((x) => x.startMs <= ms && x.endMs > ms);
    return c ? c.symbol : null;
  }

  isChordValid(sym: string): boolean {
    return parseChord(sym).valid;
  }
}

/** Wait for a context time; stops early when `cancelled()` turns true (pause, new run). */
function waitUntil(ctxTime: number, cancelled: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    const check = () => {
      const left = ctxTime - audio.now();
      if (left <= 0 || cancelled()) resolve();
      else setTimeout(check, Math.min(250, left * 1000));
    };
    check();
  });
}
