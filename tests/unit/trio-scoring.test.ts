/**
 * Trio scoring, tips and progress (D34, design step 7). The singer's verdict
 * also counts capture by the other trio voices; the melody capture stays exactly
 * what it was; a take with the third voice off never grows mastery.
 */
import { describe, expect, it } from 'vitest';
import { scoreTake, type NoteResult, type ScoreResult } from '../../src/domain/scoring';
import { chooseTip, type TipContext } from '../../src/domain/tips';
import { applyAttempt, newProgress } from '../../src/domain/progress';
import { midiToHz, parseKey } from '../../src/domain/theory';
import { takeSchema } from '../../src/store/schemas';
import type {
  Note,
  OtherVoice,
  PitchFrame,
  ScoringInput,
  Take,
  TimedNote,
} from '../../src/domain/types';
import { input, melody, target, track } from './scoring-fixtures';
import { amazingGrace } from '../../src/content/songs/amazing-grace';
import { songView, unitFor } from '../../src/domain/songview';
import { notesInSpan, timeNotes } from '../../src/domain/timeline';
import { PART_NAME, trioFor } from '../../src/domain/trio';
import { DEFAULT_SETTINGS } from '../../src/store/app';

// A close-harmony trio on the fixture rhythm: melody on top, `target` (a third
// below) as the middle voice, and a third voice another diatonic third lower.
// No two voices share a pitch class on any note.
const hoog = target;
const laag: TimedNote[] = [60, 62, 64, 66, 67, 66, 64, 60].map((p, i) => ({
  ...target[i],
  pitch: p,
}));
const other = (part: OtherVoice['part'], name: string, notes: TimedNote[]): OtherVoice => ({
  part,
  name,
  notes,
});
const HOOG = other('hoog', 'middenstem', hoog);
const LAAG = other('laag', 'onderstem', laag);
const NAMES = { melodie: 'Melodie', hoog: 'Middenstem', laag: 'Onderstem' } as const;

/** You sing the lower voice; the app sings the melody and the middle voice. */
const singLaag: ScoringInput = { ...input, target: laag, others: [HOOG] };
/** You sing the melody; the app sings both other voices. */
const singMelodie: ScoringInput = { ...input, target: melody, others: [HOOG, LAAG] };

const ctx = (o: Partial<TipContext> = {}): TipContext => ({
  attempt: 0,
  key: parseKey('G'),
  noteNames: 'letters',
  kind: 'akkoordtonen',
  tolerance: 'normaal',
  support: 0,
  streak: 1,
  masteryStreak: 3,
  mastered: false,
  voiceNames: NAMES,
  ...o,
});

/** A clean pitch track straight from the notes (no detector), one frame per 10 ms. */
function frames(notes: TimedNote[]): PitchFrame[] {
  const out: PitchFrame[] = [];
  const end = Math.max(6200, ...notes.map((n) => n.endMs + 200));
  for (let t = 0; t < end; t += 10) {
    const n = notes.find((x) => x.startMs + 30 <= t && x.endMs - 30 > t);
    out.push(n ? { t, hz: midiToHz(n.pitch), clarity: 0.95 } : { t, hz: null, clarity: 0 });
  }
  return out;
}

const sungHoog = track(hoog);
const sungLaag = track(laag);
const sungMelody = track(melody);

describe('trio capture (D34)', () => {
  it('(a) target laag, singing hoog: captured by hoog, not Raak, tip names the voice', () => {
    const r = scoreTake(sungHoog, singLaag);
    expect(r.verdict).not.toBe('raak');
    expect(r.score.voiceCaptureRatio).toBeGreaterThan(0.5);
    const long = r.notes.filter((n) => n.endMs - n.startMs >= 250);
    expect(long.every((n) => n.capturedBy === 'hoog')).toBe(true);
    expect(long.every((n) => (n.voiceCapture ?? 0) >= 0.5)).toBe(true);
    // The melody is a third away from what was sung: it captured nothing.
    expect(r.notes.every((n) => n.melodyCapture === 0)).toBe(true);
    for (let a = 0; a < 3; a++) {
      const tip = chooseTip(r, ctx({ attempt: a }));
      expect(tip.id).toBe('stemvangst');
      expect(tip.text).toMatch(/middenstem/);
      expect(tip.text).toMatch(/^Op \*A\*/);
    }
  });

  it('(b) singing the target: Raak, nothing captured', () => {
    const r = scoreTake(sungLaag, singLaag);
    expect(r.verdict).toBe('raak');
    expect(r.score.voiceCaptureRatio).toBeLessThan(0.05);
    expect(r.notes.every((n) => (n.voiceCapture ?? 0) < 0.1)).toBe(true);
    expect(chooseTip(r, ctx()).id).not.toBe('stemvangst');
  });

  it('(c) skips frames where another voice has the target’s pitch class', () => {
    // Note 4 sung an octave up: off the target, on the pitch class of the octave double.
    const sung = laag.map((n, i) => (i === 4 ? { ...n, pitch: n.pitch + 12 } : n));
    const double = other(
      'hoog',
      'middenstem',
      laag.map((n) => ({ ...n, pitch: n.pitch + 12 })),
    );
    const r = scoreTake(frames(sung), { ...singLaag, others: [double] });
    expect(r.notes[4].sungMidi! - r.notes[4].pitch).toBeGreaterThan(11);
    expect(r.notes[4].voiceCapture).toBe(0);
    expect(r.notes[4].capturedBy).toBeUndefined();
    expect(r.notes.every((n) => n.voiceCapture === 0)).toBe(true);
    // The same sung note against a voice a third away from the target does count.
    const apart = other(
      'hoog',
      'middenstem',
      laag.map((n, i) => (i === 4 ? { ...n, pitch: n.pitch + 12 + 4 } : n)),
    );
    const sungApart = laag.map((n, i) => (i === 4 ? { ...n, pitch: n.pitch + 16 } : n));
    const r2 = scoreTake(frames(sungApart), { ...singLaag, others: [apart] });
    expect(r2.notes[4].voiceCapture).toBeGreaterThan(0.5);
    expect(r2.notes[4].capturedBy).toBe('hoog');
  });

  it('(d) without `others` the result has no trio keys', () => {
    const r = scoreTake(sungHoog, input);
    expect('voiceCaptureRatio' in r.score).toBe(false);
    for (const n of r.notes) {
      expect('voiceCapture' in n).toBe(false);
      expect('capturedBy' in n).toBe(false);
    }
    const silent = scoreTake(track([]), input);
    expect('voiceCaptureRatio' in silent.score).toBe(false);
    expect(scoreTake(track([]), singLaag).score.voiceCaptureRatio).toBe(0);
  });

  it('keeps the melody capture exactly as without `others`, the melody claiming first', () => {
    // A voice an octave below the melody: frames on that pitch class belong to the melody.
    const melOct = other(
      'hoog',
      'middenstem',
      melody.map((n) => ({ ...n, pitch: n.pitch - 12 })),
    );
    for (const sung of [sungMelody, sungHoog, sungLaag]) {
      const duet = scoreTake(sung, input);
      for (const others of [[HOOG], [LAAG], [melOct], [HOOG, LAAG]]) {
        const r = scoreTake(sung, { ...input, others });
        expect(r.notes.map((n) => n.melodyCapture)).toEqual(duet.notes.map((n) => n.melodyCapture));
        expect(r.score.melodyCaptureRatio).toBe(duet.score.melodyCaptureRatio);
      }
    }
    const r = scoreTake(sungMelody, { ...input, others: [melOct] });
    expect(r.score.melodyCaptureRatio).toBeGreaterThan(0.5);
    expect(r.notes.every((n) => n.voiceCapture === 0)).toBe(true);
    expect(chooseTip(r, ctx()).id).toBe('melodievangst');
  });

  it('(e) melody as target: melodyCapture 0, the other voices still count', () => {
    const own = scoreTake(sungMelody, singMelodie);
    expect(own.verdict).toBe('raak');
    expect(own.notes.every((n) => n.melodyCapture === 0)).toBe(true);
    expect(own.score.melodyCaptureRatio).toBe(0);
    const onLaag = scoreTake(sungLaag, singMelodie);
    expect(onLaag.notes.every((n) => n.melodyCapture === 0)).toBe(true);
    expect(onLaag.verdict).not.toBe('raak');
    const long = onLaag.notes.filter((n) => n.endMs - n.startMs >= 250);
    expect(long.every((n) => n.capturedBy === 'laag')).toBe(true);
    const tip = chooseTip(onLaag, ctx());
    expect(tip.id).toBe('stemvangst');
    expect(tip.text).toMatch(/onderstem/);
  });

  it('a frame on two voices an octave apart goes to the nearer one, in any order (D35)', () => {
    const twin = other(
      'laag',
      'onderstem',
      hoog.map((n) => ({ ...n, pitch: n.pitch - 12 })),
    );
    for (const others of [
      [HOOG, twin],
      [twin, HOOG],
    ]) {
      const r = scoreTake(sungHoog, { ...singLaag, others });
      expect(r.notes.every((n) => n.capturedBy === 'hoog')).toBe(true);
      const low = scoreTake(track(twin.notes), { ...singLaag, others });
      expect(low.notes.every((n) => n.capturedBy === 'laag')).toBe(true);
    }
    // The same pitch in two voices: the first in `others` wins the tie.
    const same = other('laag', 'onderstem', hoog);
    expect(
      scoreTake(sungHoog, { ...singLaag, others: [same, HOOG] }).notes.every(
        (n) => n.capturedBy === 'laag',
      ),
    ).toBe(true);
  });

  it('names the onderstem when you sing it instead of the melody in folk (Tenor, Amazing Grace)', () => {
    // The bovenstem and onderstem are an octave apart on "I" (phrase 3); the onderstem
    // was credited to the bovenstem there, and the tip named the wrong voice.
    const view = songView(amazingGrace, { lowest: 48, highest: 69 });
    const folk = trioFor(view).fitting.find((t) => t.voicing === 'folk')!;
    const unit = unitFor(view, view.song.sections[0].id, 'p2', DEFAULT_SETTINGS.phraseLength)!;
    const timed = (notes: Note[]) =>
      timeNotes(notesInSpan(notes, unit.span), unit.span.start, view.song.bpm, 1);
    const mel = timed(folk.parts.melodie.notes);
    const up = timed(folk.parts.hoog.notes);
    const down = timed(folk.parts.laag.notes);
    expect(up.some((n, i) => n.pitch - down[i].pitch === 12)).toBe(true);
    const r = scoreTake(frames(down), {
      ...input,
      target: mel,
      melody: mel,
      keyTonic: view.key.tonic,
      keyMode: view.key.mode,
      others: [other('hoog', 'bovenstem', up), other('laag', 'onderstem', down)],
    });
    expect(r.verdict).not.toBe('raak');
    for (const n of r.notes) if (n.capturedBy) expect(n.capturedBy).toBe('laag');
    const tip = chooseTip(r, ctx({ voiceNames: PART_NAME.folk }));
    expect(tip.id).toBe('stemvangst');
    expect(tip.text).toMatch(/onderstem/);
    expect(tip.text).not.toMatch(/bovenstem/);
  });

  it('measures the nearer voice on the pitch you sang, also when the take is an octave off', () => {
    // You sing the melody an octave high, except on the notes where the stems lie an octave
    // apart: there you sing the bovenstem at its real pitch. detectOctave shifts the whole
    // take down, but the moment is still the bovenstem's (it went to the onderstem).
    const view = songView(amazingGrace, { lowest: 48, highest: 69 });
    const folk = trioFor(view).fitting.find((t) => t.voicing === 'folk')!;
    const unit = unitFor(view, view.song.sections[0].id, 'p2', DEFAULT_SETTINGS.phraseLength)!;
    const timed = (notes: Note[]) =>
      timeNotes(notesInSpan(notes, unit.span), unit.span.start, view.song.bpm, 1);
    const mel = timed(folk.parts.melodie.notes);
    const up = timed(folk.parts.hoog.notes);
    const down = timed(folk.parts.laag.notes);
    const apart = up.flatMap((n, i) => (n.pitch - down[i].pitch === 12 ? [i] : []));
    expect(apart.length).toBeGreaterThan(0);
    const sung = mel.map((n, i) => ({
      ...n,
      pitch: apart.includes(i) ? up[i].pitch : n.pitch + 12,
    }));
    const r = scoreTake(frames(sung), {
      ...input,
      target: mel,
      melody: mel,
      keyTonic: view.key.tonic,
      keyMode: view.key.mode,
      others: [other('hoog', 'bovenstem', up), other('laag', 'onderstem', down)],
    });
    expect(r.score.octaveShift).toBe(1);
    for (const i of apart) expect(r.notes[i].capturedBy, `noot ${i}`).toBe('hoog');
    const tip = chooseTip(r, ctx({ voiceNames: PART_NAME.folk }));
    expect(tip.text).toMatch(/bovenstem/);
    expect(tip.text).not.toMatch(/onderstem/);
  });

  it('breaks a tie between two equally captured voices in array order', () => {
    // Each voice sounds half of every note, and the singer follows both: a share of 1 each.
    const half = (notes: TimedNote[], second: boolean) =>
      notes.map((n) => {
        const mid = (n.startMs + n.endMs) / 2;
        return second ? { ...n, startMs: mid } : { ...n, endMs: mid };
      });
    const a = other('hoog', 'middenstem', half(hoog, false));
    const b = other('laag', 'onderstem', half(laag, true));
    const sung = frames([...half(hoog, false), ...half(laag, true)]);
    const r = scoreTake(sung, { ...singMelodie, others: [a, b] });
    expect(r.notes.every((n) => n.voiceCapture === 1 && n.capturedBy === 'hoog')).toBe(true);
    const r2 = scoreTake(sung, { ...singMelodie, others: [b, a] });
    expect(r2.notes.every((n) => n.voiceCapture === 1 && n.capturedBy === 'laag')).toBe(true);
  });

  it('a note half sung on another voice blocks Raak, even with its median on target', () => {
    // Note 3 (F#): the middle voice enters on A after 420 ms, and the singer goes with it.
    const late = hoog.map((n, i) => (i === 3 ? { ...n, startMs: n.startMs + 420 } : n));
    const sung = laag.flatMap((n, i) =>
      i === 3
        ? [
            { ...n, endMs: n.startMs + 420 },
            { ...n, startMs: n.startMs + 420, pitch: hoog[3].pitch },
          ]
        : [n],
    );
    const inp = { ...singLaag, others: [other('hoog', 'middenstem', late)] };
    const r = scoreTake(frames(sung), inp);
    expect(Math.abs(r.notes[3].cents!)).toBeLessThan(25);
    expect(r.notes[3].voiceCapture).toBe(1);
    expect(r.score.total).toBeGreaterThanOrEqual(80);
    expect(r.verdict).toBe('bijna');
    // Without the other voice the same singing would be Raak.
    expect(scoreTake(frames(sung), { ...singLaag, others: [] }).verdict).toBe('raak');
  });

  it('(f) rescoring a stored trio take after a Zod round trip gives the same result', () => {
    const scored = scoreTake(sungHoog, singLaag);
    const take: Take = {
      id: 't',
      songId: 's',
      sectionId: 'c',
      harmonyId: 'trio:close:laag',
      level: 4,
      mode: 'oefen',
      support: 0,
      at: '2026-11-28T10:00:00.000Z',
      verdict: scored.verdict,
      score: scored.score,
      pitchTrack: sungHoog,
      audioRef: 'a',
      bestOfDay: false,
      pinned: false,
      unitKey: 'p0',
      day: '2026-11-28',
      scoring: singLaag,
      tempo: 1,
      transpose: 0,
      durationMs: 5600,
      audioMime: 'audio/wav',
      latencyMs: 0,
      trio: { voicing: 'close', part: 'laag', melodyShift: 0, thirdOn: true },
    };
    const back = takeSchema.parse(JSON.parse(JSON.stringify(take)));
    expect(back.scoring.others).toEqual(singLaag.others);
    expect(back.score.voiceCaptureRatio).toBe(scored.score.voiceCaptureRatio);
    expect(scoreTake(back.pitchTrack, back.scoring)).toEqual(scored);
  });
});

/** A hand-made result: `n` notes of 700 ms, Raak unless overridden. */
function result(notes: Partial<NoteResult>[], score: Partial<ScoreResult['score']> = {}) {
  const full = notes.map((n, index): NoteResult => ({
    index,
    pitch: 64,
    sungMidi: 64,
    cents: 0,
    voicedRatio: 1,
    inTuneRatio: 1,
    nearRatio: 1,
    score: 1,
    status: 'raak',
    onsetMs: 0,
    wobbleCents: 5,
    driftCentsPerSec: 0,
    melodyCapture: 0,
    voiceCapture: 0,
    wrongSemitone: null,
    lyric: ['A', 'ma', 'zing', 'grace'][index],
    startMs: index * 700,
    endMs: (index + 1) * 700,
    ...n,
  }));
  const r: ScoreResult = {
    verdict: 'raak',
    score: {
      total: 95,
      pitch: 95,
      timing: 95,
      stability: 95,
      inTuneRatio: 0.95,
      meanCents: 0,
      melodyCaptureRatio: 0,
      voiceCaptureRatio: 0,
      octaveShift: 0,
      ...score,
    },
    notes: full,
    voicedRatio: 1,
    firstOnsetMs: 0,
    driftCentsPerSec: 0,
  };
  return r;
}

describe('trio tips (D34)', () => {
  it('stemvangst on the ratio alone points at the note most sung on a voice', () => {
    const r = result(
      [
        { voiceCapture: 0.3, capturedBy: 'laag' },
        { voiceCapture: 0.45, capturedBy: 'hoog' },
        { voiceCapture: 0.4, capturedBy: 'laag' },
        {},
      ],
      { voiceCaptureRatio: 0.29, total: 70 },
    );
    r.verdict = 'bijna';
    const tip = chooseTip(r, ctx({ attempt: 1 }));
    expect(tip.id).toBe('stemvangst');
    expect(tip.text).toBe(
      'Op *ma* trok de middenstem je mee. Zing die plek een keer heel zacht, dan hoor je het verschil.',
    );
  });

  it('stemvangst on one long note, also without names', () => {
    const r = result([{}, {}, { voiceCapture: 0.6, capturedBy: 'hoog' }, {}], {
      voiceCaptureRatio: 0.15,
    });
    const tip = chooseTip(r, ctx({ attempt: 2, voiceNames: undefined }));
    expect(tip.text).toBe(
      'Op *zing* zong je de andere stem mee. Denk aan je eigen lijn en laat de andere stem langs je heen gaan.',
    );
    // Melody capture comes first.
    const both = result([
      { melodyCapture: 0.7 },
      {},
      { voiceCapture: 0.6, capturedBy: 'hoog' },
      {},
    ]);
    expect(chooseTip(both, ctx()).id).toBe('melodievangst');
  });

  it('names the other voice when the take sat more on it than on the melody', () => {
    // Singing the upper voice, which doubles the melody an octave up on one long
    // note (as the Bovenstem of Amazing Grace for a tenor does on "zing").
    const r = result(
      [
        { voiceCapture: 1, capturedBy: 'hoog' },
        { voiceCapture: 1, capturedBy: 'hoog' },
        { melodyCapture: 1 },
        { voiceCapture: 1, capturedBy: 'hoog' },
      ],
      { melodyCaptureRatio: 0.25, voiceCaptureRatio: 0.75, total: 10 },
    );
    r.verdict = 'nog-eens';
    const tip = chooseTip(r, ctx({ attempt: 1 }));
    expect(tip.id).toBe('stemvangst');
    expect(tip.text).toContain('de middenstem');
    // As much on the melody as on the other voice: the melody is named, as before.
    const even = result([{ voiceCapture: 1, capturedBy: 'hoog' }, { melodyCapture: 1 }, {}, {}], {
      melodyCaptureRatio: 0.5,
      voiceCaptureRatio: 0.5,
    });
    expect(chooseTip(even, ctx()).id).toBe('melodievangst');
  });

  it('(h) derde-uit on a Raak without support while the third voice was off', () => {
    const r = result([{}, {}, {}, {}]);
    const tip = chooseTip(r, ctx({ thirdOff: 'Bovenstem' }));
    expect(tip).toEqual({
      id: 'derde-uit',
      text: 'Raak. Zet de bovenstem weer aan, dan telt het mee voor beheersen.',
    });
    // With support the take still counts (the support fades): no derde-uit.
    expect(chooseTip(r, ctx({ thirdOff: 'Bovenstem', support: 0.3 })).id).not.toBe('derde-uit');
    // Third voice on: the usual streak tip.
    expect(chooseTip(r, ctx()).id).toBe('zonder-steun');
    // Not a Raak: no derde-uit.
    const bijna = result([{}, {}, {}, {}], { total: 70 });
    bijna.verdict = 'bijna';
    expect(chooseTip(bijna, ctx({ thirdOff: 'Bovenstem' })).id).not.toBe('derde-uit');
  });

  it('never use forbidden words', () => {
    const scenarios: [ReturnType<typeof track>, ScoringInput][] = [
      [sungHoog, singLaag],
      [sungLaag, singLaag],
      [sungMelody, singMelodie],
      [sungLaag, singMelodie],
      [sungHoog, singMelodie],
      [track(laag, { centsOffset: -40 }), singLaag],
      [track([]), singLaag],
    ];
    for (const [t, inp] of scenarios) {
      const r = scoreTake(t, inp);
      for (let a = 0; a < 3; a++)
        for (const extra of [{}, { thirdOff: 'Middenstem' }, { voiceNames: undefined }]) {
          const tip = chooseTip(r, ctx({ attempt: a, ...extra }));
          expect(tip.text).not.toMatch(/\bfout\b|\bslecht\b|harder/i);
        }
    }
  });
});

describe('trio mastery (D34)', () => {
  const settings = { supportSteps: [1, 0.6, 0.3, 0], masteryStreak: 3 };
  it('(g) a Raak without support and the third voice off leaves streak and mastery', () => {
    const p = { ...newProgress('s', 'c', 'p0', 'trio:folk:laag', settings.supportSteps) };
    const atZero = { ...p, support: 0, streak: 2 };
    const out = applyAttempt(atZero, 'raak', settings, 91, 'x', { countsForMastery: false });
    expect(out.change).toBe('gelijk');
    expect(out.progress).toMatchObject({ support: 0, streak: 2, mastered: false, attempts: 1 });
    expect(out.progress.bestScore).toBe(91);
    expect(out.progress.lastAt).toBe('x');
    // The same take with the third voice on masters the unit.
    const on = applyAttempt(atZero, 'raak', settings, 91, 'x', { countsForMastery: true });
    expect(on).toMatchObject({ change: 'beheerst', progress: { streak: 3, mastered: true } });
    expect(applyAttempt(atZero, 'raak', settings, 91, 'x')).toEqual(on);
    // Already mastered stays mastered.
    const done = { ...atZero, streak: 3, mastered: true };
    expect(
      applyAttempt(done, 'raak', settings, 90, 'x', { countsForMastery: false }).progress,
    ).toMatchObject({ streak: 3, mastered: true });
  });

  it('a Raak with support still fades the support; a miss still counts', () => {
    const p = newProgress('s', 'c', 'p0', 'trio:folk:laag', settings.supportSteps);
    const out = applyAttempt(p, 'raak', settings, 90, 'x', { countsForMastery: false });
    expect(out).toMatchObject({ change: 'zachter', progress: { support: 0.6, streak: 0 } });
    const atZero = { ...p, support: 0, streak: 2 };
    const bijna = applyAttempt(atZero, 'bijna', settings, 70, 'x', { countsForMastery: false });
    expect(bijna.progress.streak).toBe(0);
    const nog = applyAttempt(atZero, 'nog-eens', settings, 40, 'x', { countsForMastery: false });
    expect(nog).toMatchObject({ change: 'luider', progress: { support: 0.3 } });
  });
});
