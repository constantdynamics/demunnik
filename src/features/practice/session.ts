/**
 * The practice session controller (briefing §6): one unit (phrase, pair,
 * section or song), one line, one mode. Framework-agnostic: React subscribes
 * through useSyncExternalStore; the note lane reads live data via getters.
 *
 *  oefen:    voorbeeld → met steun → vervagend → zonder → beheerst (N× Raak)
 *  doorloop: one run, then an overview per phrase
 *  vrij:     melody (and accompaniment) only, consonance/zuiver/eigen lijn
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
import type {
  HarmonyLine,
  Mode,
  Progress,
  ScoreBreakdown,
  ScoringInput,
  Settings,
  Take,
  Verdict,
  VoiceProfile,
} from '../../domain/types';
import { clock, dayKey, uid } from '../../lib/clock';
import { speakTip } from '../../lib/speak';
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
}

const PREROLL = 0.35;
const POSTROLL = 0.35;
const AUTO_NEXT_MS = 3200;

let sessionSingingMs = 0;
let pauseHintShown = false;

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
    };
    void this.loadProgress();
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
    this.set({ progress: p, support });
  }

  // ------------------------------------------------------------ material
  targetNotes() {
    if (!this.cfg.line) return [];
    return notesInSpan(this.cfg.line.notes, this.cfg.unit.span);
  }

  timedTarget() {
    const { view, unit, tempo } = this.cfg;
    // Borrow the syllable of the melody note sounding at each target note (for tips like "op *home*").
    const withLyrics = this.targetNotes().map((n) => {
      if (n.lyric) return n;
      const m = view.melody.find(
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
    return timeNotes(notesInSpan(view.melody, unit.span), unit.span.start, view.song.bpm, tempo);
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
  /** Start or continue (must be called from a tap). */
  async begin(): Promise<void> {
    this.clearTimers();
    const ok = await audio.unlock();
    if (!ok) {
      this.set({ phase: 'fout', error: 'Ik kan geen geluid afspelen. Tik nog eens op Start.' });
      return;
    }
    const m = await mic.open();
    if (!m.ok) {
      this.set({
        phase: 'fout',
        error:
          m.error === 'geen-toestemming'
            ? 'Ik mag de microfoon niet gebruiken. Geef toestemming in je browser en probeer het opnieuw.'
            : m.error === 'geen-microfoon'
              ? 'Ik vind geen microfoon. Sluit er een aan of controleer je instellingen.'
              : 'De microfoon werkt niet in deze browser.',
      });
      return;
    }
    this.applyVolumes();
    if (this.state.demoLeft > 0) await this.demo();
    else await this.run();
  }

  applyVolumes() {
    const v = this.cfg.settings.volumes;
    audio.setVolume('melody', v.melody);
    audio.setVolume('support', v.support);
    audio.setVolume('accomp', v.accomp);
    audio.setVolume('click', v.click);
    audio.setVolume('cue', v.cue);
    audio.setVolume('master', v.master);
  }

  updateConfig(p: Partial<SessionConfig>) {
    this.cfg = { ...this.cfg, ...p };
    if (p.settings) this.applyVolumes();
  }

  pause() {
    this.runToken++;
    this.clearTimers();
    this.seq.stop();
    if (this.recId) mic.cancel(this.recId);
    this.recId = null;
    this.set({ phase: 'pauze', countIn: null, autoNextAt: null });
  }

  /** Repeat the current step (demo if requested). */
  async again(withDemo = false) {
    this.clearTimers();
    this.seq.stop();
    if (withDemo) {
      this.set({ demoLeft: 1 });
      await this.demo();
    } else await this.run();
  }

  setSupport(v: number) {
    this.set({ support: v });
  }

  dispose() {
    this.disposed = true;
    this.runToken++;
    this.clearTimers();
    this.seq.stop();
    if (this.recId) mic.cancel(this.recId);
    this.unsubFrames?.();
  }

  private clearTimers() {
    if (this.autoTimer) clearTimeout(this.autoTimer);
    this.autoTimer = null;
    if (this.countTimer) clearInterval(this.countTimer);
    this.countTimer = null;
  }

  private buildArrangement(kind: 'demo' | 'run') {
    const { view, unit, settings, tempo } = this.cfg;
    const target = this.cfg.line?.notes ?? [];
    const bar = view.song.meter[0] * (4 / view.song.meter[1]);
    const countInBeats = settings.countIn || kind === 'run' ? Math.max(2, Math.round(bar)) : 0;
    const support = kind === 'demo' ? 1 : this.cfg.mode === 'vrij' ? 0 : this.state.support;
    return arrange({
      span: unit.span,
      melody: view.melody,
      target,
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
    const token = ++this.runToken;
    const arr = this.buildArrangement('demo');
    const ctx = audio.ensure();
    this.startAt = ctx.currentTime + 0.15;
    this.unitStart = arr.unitStart;
    this.voice = [];
    this.set({ phase: 'voorbeeld', result: null, overview: null, autoNextAt: null });
    this.startCountIn(arr.unitStart, arr.secPerBeat);
    this.seq.play(arr.events, this.startAt, { a4: this.cfg.settings.a4 });
    await waitUntil(this.startAt + arr.end + 0.4);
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
    const token = ++this.runToken;
    const arr = this.buildArrangement('run');
    const ctx = audio.ensure();
    const lat = this.latencyMs / 1000;
    this.startAt = ctx.currentTime + 0.2;
    this.unitStart = arr.unitStart;
    this.voice = [];
    const attempt = this.state.attempt + 1;
    this.set({ phase: 'aftellen', attempt, result: null, overview: null, autoNextAt: null });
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
    const melody = this.timedMelody();
    const chords = this.timedChords();
    this.unsubFrames?.();
    const recent: number[] = [];
    this.unsubFrames = mic.onFrames((frames: LiveFrame[]) => {
      for (const f of frames) {
        const t = f.t - origin;
        if (t < -800) continue;
        const midi = f.hz ? hzToMidi(f.hz, this.cfg.settings.a4) : null;
        const p: VoicePoint = { t, midi };
        if (this.cfg.mode === 'vrij' && midi !== null) {
          // Classify on a short moving average (~150 ms) so vibrato does not flicker the colour.
          recent.push(midi);
          if (recent.length > 15) recent.shift();
          const avg = recent.reduce((a, b) => a + b, 0) / recent.length;
          const steady = Math.abs(avg - midi) < 0.6 ? avg : midi;
          const mel = melody.find((n) => n.startMs <= t && n.endMs > t);
          const ch = chords.find((c) => c.startMs <= t && c.endMs > t);
          const cls = liveFreeClass(
            steady,
            mel ? mel.pitch : null,
            ch,
            this.cfg.settings.tolerance,
          );
          p.cls = cls.cls;
          p.inTune = cls.inTune;
        }
        if (midi === null) recent.length = 0;
        this.voice.push(p);
      }
      if (this.voice.length > 4000) this.voice.splice(0, this.voice.length - 4000);
    });
    const recFrom = this.startAt + arr.unitStart - PREROLL + lat;
    const recTo = this.startAt + arr.end + POSTROLL + lat;
    const rec = mic.record(recFrom, recTo, this.startAt + arr.unitStart + lat);
    this.recId = rec.id;
    const result = await rec.done;
    this.recId = null;
    if (token !== this.runToken || this.disposed) return;
    sessionSingingMs += (arr.end - arr.unitStart) * 1000;
    this.lastVoice = [...this.voice];
    this.set({ phase: 'beoordelen', countIn: null });
    await this.evaluate(result.frames, result.wav, origin, attempt);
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
    };
  }

  private async evaluate(frames: LiveFrame[], wav: Blob, origin: number, attempt: number) {
    const { settings, mode, unit, view, line } = this.cfg;
    const track = frames.map((f) => ({
      t: Math.round(f.t - origin),
      hz: f.hz === null ? null : Math.round(f.hz * 100) / 100,
      clarity: Math.round(f.clarity * 100) / 100,
    }));
    const input = this.scoringInput();
    const now = clock.now();
    let result: AttemptResult;
    let take: Take | null = null;
    if (mode === 'vrij' || !line) {
      const free = scoreFree(
        track,
        input.melody,
        input.chords ?? [],
        settings.tolerance,
        settings.a4,
        this.unitLengthMs,
      );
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
      let progress = this.state.progress;
      let change: AttemptResult['change'] = 'gelijk';
      if (progress && mode !== 'doorloop') {
        const out = applyAttempt(
          progress,
          scored.verdict,
          settings,
          scored.score.total,
          now.toISOString(),
        );
        progress = out.progress;
        change = out.change;
      } else if (progress && mode === 'doorloop' && scored.verdict === 'raak') {
        progress = {
          ...progress,
          mastered: true,
          lastAt: now.toISOString(),
          bestScore: Math.max(progress.bestScore ?? 0, scored.score.total),
        };
      }
      const tip = chooseTip(scored, {
        attempt,
        key: view.key,
        noteNames: settings.noteNames,
        kind: line.kind,
        tolerance: settings.tolerance,
        support: this.state.support,
        streak: progress?.streak ?? 0,
        masteryStreak: settings.masteryStreak,
        mastered: change === 'beheerst',
      });
      result = {
        verdict: scored.verdict,
        score: scored.score,
        tip,
        takeId: null,
        change,
        notes: scored.notes,
      };
      if (progress) {
        await progressRepo.put(progress);
        this.set({
          progress,
          support: mode === 'doorloop' ? this.state.support : progress.support,
        });
      }
      if (mode === 'doorloop') this.set({ overview: this.overview(track) });
    }
    if (!pauseHintShown && sessionSingingMs >= settings.pauseHintMinutes * 60000) {
      pauseHintShown = true;
      result.message = PAUSE_HINT;
    }
    if (result.verdict !== 'niet-gehoord') {
      take = {
        id: uid('take'),
        songId: this.progressId(),
        sectionId: unit.sectionId,
        phraseIndex: unit.phraseIndex,
        harmonyId: mode === 'vrij' ? undefined : line?.id,
        level: this.cfg.level,
        mode,
        support: this.state.support,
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
      };
      try {
        await takeRepo.add(take, wav);
        result.takeId = take.id;
      } catch {
        result.message = 'Je opname kon niet worden bewaard (opslag vol?).';
      }
    }
    const phase: Phase =
      mode === 'doorloop' ? 'overzicht' : result.change === 'beheerst' ? 'beheerst' : 'oordeel';
    const auto =
      settings.autoContinue &&
      phase === 'oordeel' &&
      (mode === 'oefen' || mode === 'opwarmen' || mode === 'vrij');
    const wait = AUTO_NEXT_MS + Math.min(2500, result.tip.text.length * 25);
    this.set({ phase, result, autoNextAt: auto ? Date.now() + wait : null });
    if (settings.spokenTips) speakTip(result.tip.text);
    if (auto) {
      this.autoTimer = setTimeout(() => {
        if (this.state.phase === 'oordeel') void this.run();
      }, wait);
    }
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
          melody: timeNotes(notesInSpan(view.melody, p), p.start, view.song.bpm, tempo),
          tolerance: settings.tolerance,
          a4: settings.a4,
          keyTonic: view.key.tonic,
          keyMode: view.key.mode,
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

function waitUntil(ctxTime: number): Promise<void> {
  return new Promise((resolve) => {
    const check = () => {
      const left = ctxTime - audio.now();
      if (left <= 0) resolve();
      else setTimeout(check, Math.min(250, left * 1000));
    };
    check();
  });
}
