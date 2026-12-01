/**
 * Rule-based coaching tips (briefing §6.5 and bijlage B). At most one tip per
 * attempt, the most important first: melody capture → capture by another trio
 * voice → wrong note → too high/low → entry → holding → compliment. Concrete,
 * with a place. Never "fout", never "harder". Variants rotate by attempt number
 * (deterministic).
 */
import { displayNote, intervalFamily, type KeyInfo } from './theory';
import { TOLERANCE_CENTS, type FreeResult, type NoteResult, type ScoreResult } from './scoring';
import type { HarmonyKind, Tolerance, TrioPart } from './types';

export interface Tip {
  id: string;
  text: string; // '*word*' marks emphasis
}

const ORDINALS = [
  'eerste',
  'tweede',
  'derde',
  'vierde',
  'vijfde',
  'zesde',
  'zevende',
  'achtste',
  'negende',
  'tiende',
  'elfde',
  'twaalfde',
  'dertiende',
  'veertiende',
  'vijftiende',
  'zestiende',
];

function cleanLyric(l: string): string {
  return l.replace(/[-.,;:!?"]/g, '').trim();
}

/** "op *home*", "op de derde noot", "aan het eind van de frase". */
export function place(notes: NoteResult[], i: number, opts: { endPhrase?: boolean } = {}): string {
  const n = notes[i];
  if (n?.lyric && cleanLyric(n.lyric)) return `op *${cleanLyric(n.lyric)}*`;
  // Melisma: borrow the syllable it continues.
  for (let j = i - 1; j >= 0 && j >= i - 2; j--) {
    if (notes[j].lyric && cleanLyric(notes[j].lyric!)) return `op *${cleanLyric(notes[j].lyric!)}*`;
  }
  if (opts.endPhrase && i === notes.length - 1 && notes.length > 2)
    return 'aan het eind van de frase';
  if (i === notes.length - 1 && notes.length > 3) return 'op de laatste noot';
  return i < ORDINALS.length ? `op de ${ORDINALS[i]} noot` : `op noot ${i + 1}`;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const pick = <T>(xs: T[], attempt: number): T => xs[Math.abs(attempt) % xs.length];

export interface TipContext {
  attempt: number;
  key: KeyInfo;
  noteNames: 'letters' | 'solmisatie';
  kind?: HarmonyKind;
  intervalFamily?: string; // what this unit of the line keeps against the melody: 'terts', 'sext'
  intervalShare?: number; // share of the unit's duration in that family
  tolerance: Tolerance;
  support: number; // support level used in this attempt
  streak: number; // raak-streak without support after this attempt
  masteryStreak: number;
  mastered: boolean;
  /** extra (D34): names of the trio voices, e.g. { hoog: 'Bovenstem' }; trio only. */
  voiceNames?: Partial<Record<TrioPart, string>>;
  /** extra (D34): name of the third voice when it was switched off during this take. */
  thirdOff?: string;
  /** extra (D35): the third voice is heard again now (it was off for part of the take). */
  thirdBackOn?: boolean;
  /** extra (D36): you started without your own voice and switched it on while singing. */
  ownVoiceRaised?: boolean;
}

export function chooseTip(result: ScoreResult, ctx: TipContext): Tip {
  const a = ctx.attempt;
  const notes = result.notes;
  const tol = TOLERANCE_CENTS[ctx.tolerance];
  const name = (m: number) => displayNote(m, ctx.key, ctx.noteNames);

  if (result.verdict === 'niet-gehoord') {
    return {
      id: 'niet-gehoord',
      text: pick(
        [
          'Ik hoorde je niet. Staat je microfoon aan?',
          'Ik hoorde bijna niets. Staat de microfoon aan, en is hij niet afgedekt?',
        ],
        a,
      ),
    };
  }

  // Praise only where it is earned (§1: never fake enthusiasm).
  const good = result.verdict === 'raak' || result.verdict === 'bijna';

  // 1. Melody capture. In a trio another voice comes first when it captured more of
  // the take than the melody did: one of its notes may double the melody an octave
  // away, and the tip should name the voice you really sang (D34).
  const capIdx = notes.findIndex((n) => n.melodyCapture >= 0.5 && n.endMs - n.startMs >= 250);
  const voiceIdx = notes.findIndex(
    (n) => (n.voiceCapture ?? 0) >= 0.5 && n.endMs - n.startMs >= 250,
  );
  const voiceCaught = (result.score.voiceCaptureRatio ?? 0) >= 0.25 || voiceIdx >= 0;
  const voiceFirst =
    voiceCaught && (result.score.voiceCaptureRatio ?? 0) > result.score.melodyCaptureRatio;
  if (!voiceFirst && (result.score.melodyCaptureRatio >= 0.25 || capIdx >= 0)) {
    const i = capIdx >= 0 ? capIdx : 0;
    const p = place(notes, i);
    return {
      id: 'melodievangst',
      text: pick(
        [
          `${cap(p)} belandde je op de melodie. Houd je eigen toon vast en luister naar de afstand.`,
          `${cap(p)} trok de melodie je mee. Zing die plek een keer heel zacht, dan hoor je het verschil.`,
          `${cap(p)} zong je de melodie mee. Denk aan je eigen lijn en laat de melodie langs je heen gaan.`,
        ],
        a,
      ),
    };
  }

  // 1b. Capture by another trio voice (D34), with the same thresholds.
  if (voiceCaught) {
    // Without one clear note: the note most sung on another voice (the first on a tie).
    const i =
      voiceIdx >= 0
        ? voiceIdx
        : notes.reduce(
            (b, n, k) => ((n.voiceCapture ?? 0) > (notes[b].voiceCapture ?? 0) ? k : b),
            0,
          );
    const by = notes[i]?.capturedBy;
    const stem = ((by && ctx.voiceNames?.[by]) || 'andere stem').toLowerCase();
    const p = place(notes, i);
    return {
      id: 'stemvangst',
      text: pick(
        [
          `${cap(p)} belandde je op de ${stem}. Houd je eigen toon vast en luister naar de afstand.`,
          `${cap(p)} trok de ${stem} je mee. Zing die plek een keer heel zacht, dan hoor je het verschil.`,
          `${cap(p)} zong je de ${stem} mee. Denk aan je eigen lijn en laat de ${stem} langs je heen gaan.`,
        ],
        a,
      ),
    };
  }

  // 2. Wrong note.
  const wrong = notes
    .map((n, i) => ({ n, i }))
    .filter(({ n }) => n.status === 'mis' && n.wrongSemitone !== null && n.endMs - n.startMs >= 200)
    .sort((x, y) => y.n.endMs - y.n.startMs - (x.n.endMs - x.n.startMs))[0];
  if (wrong) {
    const p = place(notes, wrong.i);
    const target = name(wrong.n.pitch);
    const sung = name(wrong.n.wrongSemitone!);
    return {
      id: 'verkeerde-noot',
      text: pick(
        [
          `${result.verdict === 'raak' ? 'Bijna perfect' : result.verdict === 'bijna' ? 'Bijna' : 'Nog niet'}. ${cap(p)} is het een ${target}, jij zong een ${sung}. Luister even terug.`,
          `${cap(p)} hoort een ${target}; jij zat op een ${sung}. Tik bij het terugluisteren op die plek.`,
        ],
        a,
      ),
    };
  }

  // 3. Too high / too low (whole phrase, drift, or one long note).
  const drift = result.driftCentsPerSec;
  const durSec = notes.length ? (notes[notes.length - 1].endMs - notes[0].startMs) / 1000 : 0;
  if (drift !== null && durSec >= 3 && Math.abs(drift * durSec) >= 30) {
    return drift < 0
      ? {
          id: 'te-laag',
          text: pick(
            [
              good
                ? 'Mooi, alleen aan het eind zakte je iets weg. Blijf boven op de toon.'
                : 'Je zakte gaandeweg weg. Blijf boven op de toon en luister naar de inzetnoot.',
              'Je zakte gaandeweg een beetje. Denk elke nieuwe noot net iets hoger.',
            ],
            a,
          ),
        }
      : {
          id: 'te-hoog',
          text: pick(
            [
              good
                ? 'Mooi, alleen je liep gaandeweg iets op. Laat de toon rustig liggen.'
                : 'Je liep gaandeweg op. Laat de toon rustig liggen en zet zachter in.',
              'Je steeg gaandeweg een beetje. Ontspan en zet de noten zachter in.',
            ],
            a,
          ),
        };
  }
  const mean = result.score.meanCents;
  if (Math.abs(mean) >= Math.max(15, tol.green * 0.8)) {
    const low = mean < 0;
    const cents = Math.abs(Math.round(mean));
    const big = cents > tol.orange;
    const texts = big
      ? [
          `Je zat gemiddeld ${cents} cent te ${low ? 'laag' : 'hoog'}: bijna een halve toon. Zing de inzetnoot na en mik ${low ? 'hoger' : 'lager'}.`,
          `Over het geheel ${cents} cent te ${low ? 'laag' : 'hoog'}. Luister eerst naar de steunstem en stem je toon daarop af.`,
        ]
      : good
        ? [
            `Je zat over het geheel iets te ${low ? 'laag' : 'hoog'}. ${low ? 'Mik net boven de toon.' : 'Laat de toon een fractie zakken.'}`,
            `Mooi van lijn, alleen een tikje te ${low ? 'laag' : 'hoog'} (${cents} cent). ${low ? 'Denk de toon iets hoger.' : 'Zet de noten rustiger in.'}`,
          ]
        : [
            `Je zat over het geheel te ${low ? 'laag' : 'hoog'} (gemiddeld ${cents} cent). ${low ? 'Mik net boven de toon.' : 'Laat de toon een fractie zakken.'}`,
            `Gemiddeld ${cents} cent te ${low ? 'laag' : 'hoog'}. Luister naar de steunstem en stem je toon daarop af.`,
          ];
    return { id: low ? 'te-laag' : 'te-hoog', text: pick(texts, a) };
  }
  const offNote = notes
    .map((n, i) => ({ n, i }))
    .filter(
      ({ n }) => n.cents !== null && Math.abs(n.cents) > tol.green && n.endMs - n.startMs >= 400,
    )
    .sort((x, y) => Math.abs(y.n.cents!) - Math.abs(x.n.cents!))[0];
  if (offNote && result.verdict !== 'raak') {
    const p = place(notes, offNote.i, { endPhrase: true });
    return offNote.n.cents! < 0
      ? {
          id: 'te-laag',
          text: pick(
            [
              `${cap(p)} zat je iets te laag. Mik er net boven.`,
              `${cap(p)} zakte je iets onder de toon. Blijf er bovenop.`,
            ],
            a,
          ),
        }
      : {
          id: 'te-hoog',
          text: pick(
            [
              `${cap(p)} zat je iets te hoog. Laat hem een fractie zakken.`,
              `${cap(p)} schoot je iets boven de toon. Zet hem zachter in.`,
            ],
            a,
          ),
        };
  }

  // 4. Entry.
  const on = result.firstOnsetMs;
  if (on !== null && on > 150) {
    return {
      id: 'inzet-laat',
      text: pick(
        [
          'Je kwam iets laat binnen. Adem een tel eerder in.',
          'De inzet was net te laat. Adem in op de tel vóór je eerste noot.',
        ],
        a,
      ),
    };
  }
  if (on !== null && on < -150) {
    return {
      id: 'inzet-vroeg',
      text: pick(
        [
          'Je was er iets te vroeg bij. Wacht de tel rustig af.',
          'Je zette net te vroeg in. Luister naar het aftellen en wacht op de tel.',
        ],
        a,
      ),
    };
  }

  // 5. Holding.
  const wobbly = notes
    .map((n, i) => ({ n, i }))
    .filter(({ n }) => n.endMs - n.startMs >= 800 && (n.wobbleCents ?? 0) > 25)
    .sort((x, y) => (y.n.wobbleCents ?? 0) - (x.n.wobbleCents ?? 0))[0];
  if (wobbly) {
    const p = place(notes, wobbly.i);
    return {
      id: 'vasthouden',
      text: pick(
        [
          `De lange noot ${p} wiebelde. Steun hem met je adem.`,
          `${cap(p)} bleef de toon niet stil liggen. Adem rustig door en houd hem vast.`,
        ],
        a,
      ),
    };
  }

  // 6. Status and compliment, only after the problem checks above.
  // A Raak without support while the third voice was off does not count towards mastery (D34).
  if (result.verdict === 'raak' && ctx.support === 0 && ctx.thirdOff) {
    const third = ctx.thirdOff.toLowerCase();
    return {
      id: 'derde-uit',
      text: ctx.thirdBackOn
        ? `Raak. De ${third} stond even uit, dus deze telt niet mee voor beheersen. Laat hem aan, dan telt de volgende wel.`
        : `Raak. Zet de ${third} weer aan, dan telt het mee voor beheersen.`,
    };
  }
  // Your own voice switched on while you sang: that Raak does not count either (D36).
  if (result.verdict === 'raak' && ctx.ownVoiceRaised) {
    return {
      id: 'stem-aan',
      text: 'Raak. Je eigen stem zong mee, dus deze telt niet mee voor beheersen. Zet hem uit als je het alleen wilt proberen.',
    };
  }
  if (result.verdict === 'raak' && ctx.mastered) {
    return { id: 'beheerst', text: 'Deze frase zit. Zullen we hem aan de volgende koppelen?' };
  }
  const silentNotes = notes.filter((n) => n.status === 'stil').length;
  if (result.score.octaveShift && result.verdict !== 'nog-eens' && silentNotes === 0) {
    return {
      id: 'octaaf',
      text: `${result.verdict === 'raak' ? 'Raak' : 'Mooi'}, een octaaf ${result.score.octaveShift < 0 ? 'lager' : 'hoger'}. De lijn klopt.`,
    };
  }
  if (
    result.verdict === 'raak' &&
    ctx.support === 0 &&
    ctx.streak > 0 &&
    ctx.streak < ctx.masteryStreak
  ) {
    const left = ctx.masteryStreak - ctx.streak;
    return {
      id: 'zonder-steun',
      text:
        ctx.streak === 1
          ? `Je doet het nu zonder steun. Nog ${left === 1 ? 'één keer' : `${left === 2 ? 'twee' : left} keer`} zo, dan is deze frase van jou.`
          : `Weer raak zonder steun. Nog ${left === 1 ? 'één keer' : `${left} keer`}.`,
    };
  }
  if (silentNotes > 0 && result.verdict !== 'raak') {
    const first = notes.findIndex((n) => n.status === 'stil');
    return {
      id: 'stil',
      text: pick(
        [
          `${cap(place(notes, first))} hoorde ik je niet. Zing de hele frase door, ook als je twijfelt.`,
          `Niet alle noten kwamen door; ${place(notes, first)} bleef het stil. Houd de lijn vast tot het eind.`,
        ],
        a,
      ),
    };
  }
  if (result.verdict === 'raak') {
    const famOk = ctx.intervalFamily === 'terts' || ctx.intervalFamily === 'sext';
    const share = ctx.intervalShare ?? 0;
    const famText = famOk
      ? share >= 0.85
        ? `Raak. Je hield de ${ctx.intervalFamily} de hele frase vast.`
        : share >= 0.5
          ? `Raak. Je hield vooral de ${ctx.intervalFamily} mooi vast.`
          : null
      : null;
    return {
      id: 'compliment',
      text: pick(
        [
          famText ?? 'Raak. Zuiver en op tijd.',
          `Raak. ${Math.round(result.score.inTuneRatio * 100)}% van de tijd zuiver, en je bleef bij je eigen lijn.`,
          'Raak. Je inzet en je lange noten zaten goed.',
        ],
        a,
      ),
    };
  }
  return {
    id: 'algemeen',
    text: pick(
      [
        'Het begint te komen. Luister even terug naar waar het schuurt.',
        'Nog een keer, rustig. Luister eerst naar de inzetnoot.',
      ],
      a,
    ),
  };
}

export function chooseFreeTip(result: FreeResult, attempt: number): Tip {
  if (result.verdict === 'niet-gehoord')
    return { id: 'niet-gehoord', text: 'Ik hoorde je niet. Staat je microfoon aan?' };
  if (result.eigenLijn < 60) {
    return {
      id: 'vrij-melodie',
      text: pick(
        [
          'Je zat vaak op de melodie. Zoek een terts erboven of eronder.',
          'Veel melodie gehoord. Kies een toon een terts lager en blijf daar in de buurt.',
        ],
        attempt,
      ),
    };
  }
  const bad = result.moments.find((m) => m.kind === 'schuurt');
  if (bad && result.passend < 85) {
    const where = bad.lyric ? `Op *${cleanLyric(bad.lyric)}*` : 'Op één plek';
    return {
      id: 'vrij-schuurt',
      text: `${where} schuurde het: een ${intervalFamily(bad.interval)} tegen de melodie. Probeer daar een terts of sext.`,
    };
  }
  const good = result.moments.find((m) => m.kind === 'mooi');
  if (good) {
    const where = good.lyric ? `Op *${cleanLyric(good.lyric)}*` : 'Halverwege';
    return {
      id: 'vrij-mooi',
      text: `${where} koos je de ${intervalFamily(good.interval)}. Dat klonk mooi.`,
    };
  }
  if (result.zuiver < 60)
    return {
      id: 'vrij-zuiver',
      text: 'Mooie keuzes; nu nog zuiverder. Houd elke toon even stil voor je verder gaat.',
    };
  return {
    id: 'vrij-compliment',
    text: 'Passend, zuiver en een eigen lijn. Zo klinkt een tweede stem.',
  };
}

export const PAUSE_HINT = 'Je zingt al twintig minuten. Even water en een paar minuten rust?';
