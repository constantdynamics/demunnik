/**
 * Zod schemas for everything that crosses a trust boundary: imported files,
 * backups and stored data.
 */
import { z } from 'zod';

export const noteSchema = z.object({
  pitch: z.number().min(0).max(127),
  start: z.number().min(0),
  dur: z.number().positive(),
  lyric: z.string().max(200).optional(),
});

export const harmonyNoteSchema = noteSchema.extend({ why: z.string().max(300).optional() });

export const chordSchema = z.object({
  start: z.number().min(0),
  symbol: z.string().min(1).max(24),
});

export const sectionSchema = z.object({
  id: z.string().min(1).max(80),
  label: z.string().max(80),
  start: z.number().min(0),
  end: z.number().min(0),
  phrases: z.array(z.object({ start: z.number(), end: z.number() })).max(500),
  together: z.boolean().optional(),
  manualPhrases: z.boolean().optional(),
});

export const harmonyLineSchema = z.object({
  id: z.string().min(1).max(120),
  kind: z.enum([
    'unisono',
    'octaaf',
    'bordun',
    'grondtonen',
    'terts-boven',
    'terts-onder',
    'sext-onder',
    'akkoordtonen',
    'eigen',
  ]),
  style: z.enum(['folk-boven', 'duet-parallel', 'pop-backing', 'close']).optional(),
  source: z.enum(['engine', 'auteur', 'import', 'ingezongen']),
  notes: z.array(harmonyNoteSchema).max(20000),
  name: z.string().max(120).optional(),
  placement: z.enum(['boven', 'onder']).optional(),
  level: z.number().min(0).max(6).optional(),
  remarks: z.array(z.string()).optional(),
  explain: z.string().max(300).optional(),
});

export const songSchema = z.object({
  id: z.string().min(1).max(120),
  title: z.string().min(1).max(200),
  artist: z.string().max(200).optional(),
  origin: z.enum(['ingebouwd', 'eigen']),
  publicDomain: z.boolean(),
  key: z.string().min(1).max(8),
  meter: z.tuple([z.number().int().min(1).max(16), z.number().int().min(1).max(16)]),
  bpm: z.number().min(20).max(320),
  melody: z.array(noteSchema).max(20000),
  chords: z.array(chordSchema).max(20000),
  sections: z.array(sectionSchema).max(200),
  harmonies: z.array(harmonyLineSchema).max(50),
  stylePreset: z.string().max(60).optional(),
  transpose: z.number().int().min(-24).max(24),
  audioRef: z.string().max(200).optional(),
  audioOffsetMs: z.number().optional(),
  createdAt: z.string(),
  updatedAt: z.string().optional(),
  placement: z.enum(['boven', 'onder']).optional(),
  lyricsLines: z.array(z.object({ sectionId: z.string(), text: z.string().max(2000) })).optional(),
  notesForUser: z.string().max(2000).optional(),
  credits: z.string().max(2000).optional(),
});

const pitchFrameSchema = z.object({
  t: z.number(),
  hz: z.number().nullable(),
  clarity: z.number(),
});
const timedNoteSchema = z.object({
  pitch: z.number(),
  startMs: z.number(),
  endMs: z.number(),
  lyric: z.string().optional(),
  why: z.string().optional(),
});
const trioPartSchema = z.enum(['melodie', 'hoog', 'laag']);
// Trio (D34/D35): the other voices are part of the scoring input, so a trio verdict
// can be recomputed from the stored take alone.
const otherVoiceSchema = z.object({
  part: trioPartSchema,
  name: z.string().max(80),
  notes: z.array(timedNoteSchema),
});
const takeTrioSchema = z.object({
  voicing: z.enum(['close', 'folk', 'gospel', 'boven']),
  part: trioPartSchema,
  melodyShift: z.number(),
  thirdOn: z.boolean(),
});

export const takeSchema = z.object({
  id: z.string(),
  songId: z.string(),
  sectionId: z.string(),
  phraseIndex: z.number().optional(),
  harmonyId: z.string().optional(),
  level: z.number(),
  mode: z.enum(['oefen', 'doorloop', 'vrij', 'opwarmen']),
  support: z.number(),
  at: z.string(),
  verdict: z.enum(['raak', 'bijna', 'nog-eens', 'niet-gehoord']),
  score: z.object({
    total: z.number(),
    pitch: z.number(),
    timing: z.number(),
    stability: z.number(),
    inTuneRatio: z.number(),
    meanCents: z.number(),
    melodyCaptureRatio: z.number(),
    octaveShift: z.union([z.literal(-1), z.literal(0), z.literal(1)]).optional(),
    consonanceRatio: z.number().optional(),
    ownLineRatio: z.number().optional(),
    voiceCaptureRatio: z.number().optional(),
  }),
  tipId: z.string().optional(),
  tipText: z.string().optional(),
  pitchTrack: z.array(pitchFrameSchema),
  audioRef: z.string(),
  bestOfDay: z.boolean(),
  pinned: z.boolean(),
  unitKey: z.string(),
  day: z.string(),
  scoring: z.object({
    target: z.array(timedNoteSchema),
    melody: z.array(timedNoteSchema),
    chords: z
      .array(
        z.object({
          startMs: z.number(),
          endMs: z.number(),
          symbol: z.string(),
          pcs: z.array(z.number()),
          root: z.number(),
        }),
      )
      .optional(),
    tolerance: z.enum(['streng', 'normaal', 'mild']),
    a4: z.number(),
    keyTonic: z.number(),
    keyMode: z.enum(['major', 'minor']),
    others: z.array(otherVoiceSchema).max(4).optional(),
  }),
  tempo: z.number(),
  transpose: z.number(),
  durationMs: z.number(),
  audioMime: z.string(),
  latencyMs: z.number(),
  audioStartMs: z.number().optional(),
  attempt: z.number().optional(),
  trio: takeTrioSchema.optional(),
});

export const progressSchema = z.object({
  key: z.string(),
  songId: z.string(),
  sectionId: z.string(),
  phraseIndex: z.number().optional(),
  harmonyId: z.string(),
  support: z.number(),
  streak: z.number(),
  mastered: z.boolean(),
  lastAt: z.string().optional(),
  unitKey: z.string(),
  bestScore: z.number().optional(),
  attempts: z.number().optional(),
});

export const BACKUP_FORMAT = 'demunnik-backup';
export const BACKUP_VERSION = 1;

export const backupSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  version: z.number().int().min(1),
  exportedAt: z.string(),
  songs: z.array(songSchema),
  takes: z.array(takeSchema),
  progress: z.array(progressSchema),
  kv: z.array(z.object({ key: z.string(), value: z.unknown() })),
  audio: z.array(z.object({ id: z.string(), mime: z.string(), base64: z.string() })),
});

export type Backup = z.infer<typeof backupSchema>;
