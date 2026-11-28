/**
 * Core data model (briefing §14), with a few additions marked "extra" that make
 * every verdict reproducible and prepare for more than two voices (Fase 2).
 */

export type Midi = number; // 60 = C4
export type Beat = number; // quarter-note beats from the start of the song

export interface Note {
  pitch: Midi;
  start: Beat;
  dur: Beat;
  lyric?: string;
}

export interface ChordEvent {
  start: Beat;
  symbol: string; // 'G', 'Em7', 'D/F#'
}

export interface Phrase {
  start: Beat;
  end: Beat;
}

export interface Section {
  id: string;
  label: string; // 'Couplet 1', 'Refrein'
  start: Beat;
  end: Beat;
  phrases: Phrase[]; // automatic, adjustable
  together?: boolean; // duet: is this part sung together?
  manualPhrases?: boolean; // extra: phrases were edited by hand, do not recompute
}

export type HarmonyKind =
  | 'unisono'
  | 'octaaf'
  | 'bordun'
  | 'grondtonen'
  | 'terts-boven'
  | 'terts-onder'
  | 'sext-onder'
  | 'akkoordtonen'
  | 'eigen';

export type StyleId = 'folk-boven' | 'duet-parallel' | 'pop-backing' | 'close';

export type Placement = 'boven' | 'onder';

export interface HarmonyNote extends Note {
  why?: string; // 'terts boven', 'kwint van D'
}

export interface HarmonyLine {
  id: string;
  kind: HarmonyKind;
  style?: StyleId;
  source: 'engine' | 'auteur' | 'import' | 'ingezongen';
  notes: HarmonyNote[];
  name?: string; // extra: display name, e.g. 'Gospelstem'
  placement?: Placement; // extra
  level?: number; // extra: suggested level (§7)
  remarks?: string[]; // extra: engine remarks such as "een octaaf lager gelegd"
  explain?: string; // extra: what this line sounds like, when it differs from its kind
  octaveShift?: number; // extra: semitones the whole line was moved for the range (engine/fit)
}

export interface Song {
  id: string;
  title: string;
  artist?: string;
  origin: 'ingebouwd' | 'eigen';
  publicDomain: boolean;
  key: string; // 'G', 'Am'
  meter: [number, number];
  bpm: number;
  melody: Note[];
  chords: ChordEvent[];
  sections: Section[];
  harmonies: HarmonyLine[];
  stylePreset?: string; // e.g. 'country-roads' from bijlage A
  transpose: number; // semitones
  audioRef?: string; // own audio file (experimental)
  audioOffsetMs?: number;
  createdAt: string;
  placement?: Placement; // extra: force harmony above/below (§19.7)
  lyricsLines?: { sectionId: string; text: string }[]; // extra: lyrics from a chord sheet
  notesForUser?: string; // extra: e.g. "zing de melodie in"
  credits?: string; // extra
}

export interface PitchFrame {
  t: number; // ms
  hz: number | null;
  clarity: number;
}

export interface ScoreBreakdown {
  total: number; // 0–100
  pitch: number;
  timing: number;
  stability: number;
  inTuneRatio: number;
  meanCents: number; // + too high, − too low
  melodyCaptureRatio: number;
  octaveShift?: -1 | 0 | 1;
  consonanceRatio?: number; // free mode
  ownLineRatio?: number; // free mode
}

export type Verdict = 'raak' | 'bijna' | 'nog-eens' | 'niet-gehoord';
export type Mode = 'oefen' | 'doorloop' | 'vrij' | 'opwarmen';
export type Tolerance = 'streng' | 'normaal' | 'mild';

/** A note placed in time (milliseconds from the start of the take's unit). */
export interface TimedNote {
  pitch: Midi;
  startMs: number;
  endMs: number;
  lyric?: string;
  why?: string;
}

/** A chord placed in time, as pitch classes (0 = C). */
export interface TimedChord {
  startMs: number;
  endMs: number;
  symbol: string;
  pcs: number[];
  root: number;
}

/** extra: everything needed to recompute a verdict from the stored pitch track. */
export interface ScoringInput {
  target: TimedNote[];
  melody: TimedNote[];
  chords?: TimedChord[];
  tolerance: Tolerance;
  a4: number;
  keyTonic: number; // pitch class
  keyMode: 'major' | 'minor';
}

export interface Take {
  id: string;
  songId: string;
  sectionId: string;
  phraseIndex?: number;
  harmonyId?: string; // missing in free mode
  level: number;
  mode: Mode;
  support: number; // 0–1, support-voice volume
  at: string; // ISO date-time
  verdict: Verdict;
  score: ScoreBreakdown;
  tipId?: string;
  tipText?: string; // extra
  pitchTrack: PitchFrame[];
  audioRef: string;
  bestOfDay: boolean;
  pinned: boolean;
  unitKey: string; // extra: 'p3', 'p2-3', 'sectie', 'lied'
  day: string; // extra: local date 'YYYY-MM-DD' (from clock)
  scoring: ScoringInput; // extra
  tempo: number; // extra: tempo factor
  transpose: number; // extra
  durationMs: number; // extra
  audioMime: string; // extra
  latencyMs: number; // extra: latency correction that was applied
  audioStartMs?: number; // extra: unit time of the first recorded sample (−pre-roll)
  attempt?: number; // extra: attempt number in the session (for tip variants)
}

export interface Progress {
  songId: string;
  sectionId: string;
  phraseIndex?: number;
  harmonyId: string;
  support: number;
  streak: number;
  mastered: boolean;
  lastAt?: string;
  unitKey: string; // extra
  key: string; // extra: primary key
  bestScore?: number; // extra
  attempts?: number; // extra
}

export type OutputType = 'bedraad' | 'bluetooth' | 'speaker';

export interface VoiceProfile {
  lowest: Midi;
  highest: Midi;
  latencyMs: Record<OutputType, number>;
  latencyMeasured?: Partial<Record<OutputType, boolean>>; // extra
  voiceType?: string; // extra: 'bariton' …
}

export interface Settings {
  tolerance: Tolerance;
  a4: number; // 440
  noteNames: 'letters' | 'solmisatie';
  phraseLength: 'kort' | 'regel' | 'couplet';
  supportSteps: number[]; // [1, 0.6, 0.3, 0]
  masteryStreak: number; // 3
  countIn: boolean;
  startNote: boolean;
  spokenTips: boolean; // default off
  keepTakesDays: number; // 7
  theme: 'systeem' | 'licht' | 'donker';
  // extra
  outputType: OutputType;
  demoCount: number; // how many listening examples before singing
  autoContinue: boolean;
  accompaniment: 'uit' | 'piano' | 'gitaar';
  volumes: {
    melody: number;
    support: number;
    accomp: number;
    click: number;
    cue: number;
    master: number;
  };
  showLyrics: boolean;
  pauseHintMinutes: number;
  experimentalAudio: boolean;
  onboarded: boolean;
}
