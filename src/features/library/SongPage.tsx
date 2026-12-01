/**
 * Lied: sections, levels/lines, best scores and start buttons.
 * Samenzang (D32–D35): two voices (you and the melody) or three. Driestemmig
 * shows the trio the app chose for your range, the part you sing, why this
 * voicing, and a transposition when no trio (or no trio with the melody) fits.
 */
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Pencil, Play, Trash2, Volume2 } from 'lucide-react';
import { Button, Card, Chosen, PageHeader, Segmented, VerdictMark } from '../../components/ui';
import { KIND_EXPLAIN, KIND_LEVEL, suggestTranspose } from '../../domain/harmony';
import { nextStep } from '../../domain/progress';
import {
  presetStyle,
  sectionPhrases,
  songView,
  STYLE_PRESETS,
  suggestedLine,
  type SongView,
} from '../../domain/songview';
import {
  keyLabel,
  noteName,
  parseKey,
  transposeChordSymbol,
  transposeKey,
} from '../../domain/theory';
import { transposeNotes } from '../../domain/timeline';
import {
  anchorPart,
  outOfRangeTail,
  sungOutOfRange,
  suggestTrioTranspose,
  thirdPart,
  trioFor,
  trioLineById,
  trioUnavailable,
  VOICINGS,
  type Trio,
  type TrioChoice,
} from '../../domain/trio';
import type { Note, Placement, TrioPart } from '../../domain/types';
import { audio } from '../../audio/engine';
import { Sequencer } from '../../audio/sequencer';
import { arrange } from '../../domain/arrange';
import { useAsync } from '../../lib/useAsync';
import { useApp } from '../../store/app';
import { progressRepo } from '../../store/repos';

const LEVEL_NAMES = [
  'Opwarmen',
  'Bordun en grondtonen',
  'Parallelle tertsen',
  'Sexten en wisselen',
  'Akkoordtonenlijn',
  'Begeleid kiezen',
  'Vrij improviseren',
];
const preview = new Sequencer();

type Samenzang = 'twee' | 'drie';
const isTrioId = (id: string | undefined) => !!id?.startsWith('trio:');

export default function SongPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { songs, profile, settings, saveSong, deleteSong } = useApp();
  const song = songs.find((s) => s.id === id);
  const range = { lowest: profile.lowest, highest: profile.highest };
  const view = useMemo(
    () => (song ? songView(song, { lowest: profile.lowest, highest: profile.highest }) : null),
    [song, profile.lowest, profile.highest],
  );
  const { data: progress } = useAsync(() => progressRepo.forSong(id), [id]);
  const [lineId, setLineId] = useState<string | null>(null);
  // Driestemmig: the chosen trio part id (`trio:<voicing>:<part>`), and two or three voices.
  const [trioId, setTrioId] = useState<string | null>(null);
  const [samenzang, setSamenzang] = useState<Samenzang | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const suggestion = useMemo(() => {
    if (!song || !song.melody.length || !view) return null;
    const line = suggestedLine(view);
    if (!line || line.source !== 'engine') return null;
    const res = suggestTranspose(
      (t) => {
        const keyName = transposeKey(song.key, t + song.transpose);
        const key = parseKey(keyName);
        return {
          melody: transposeNotes(song.melody, t + song.transpose),
          chords: song.chords.map((c) => ({
            ...c,
            symbol: transposeChordSymbol(c.symbol, t + song.transpose, key.flats),
          })),
          key,
          meter: song.meter,
          range,
          placement: view.placement,
          sections: song.sections,
        };
      },
      line.kind,
      presetStyle(song),
    );
    return res.transpose !== 0 ? res.transpose : null;
  }, [song, view]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!song || !view)
    return (
      <div className="p-6">
        <p>Dit liedje bestaat niet (meer).</p>
        <Link to="/liedjes" className="inline-flex min-h-12 items-center underline">
          Naar de liedjes
        </Link>
      </div>
    );

  const lines = view.lines.filter((l) => l.notes.length);
  // Default: the line you practised last on this song, else the coach's suggestion.
  // Duet lines and trio parts each keep their own "last practised".
  const recent = [...(progress ?? [])].sort((a, b) =>
    (b.lastAt ?? '').localeCompare(a.lastAt ?? ''),
  );
  const lastLineId = recent[0]?.harmonyId;
  const lastDuetId = recent.find((p) => !isTrioId(p.harmonyId))?.harmonyId;
  const lastTrioId = recent.find((p) => isTrioId(p.harmonyId))?.harmonyId;
  const line = lines.find((l) => l.id === (lineId ?? lastDuetId)) ?? suggestedLine(view);
  const noMelody = !song.melody.length;
  // Driestemmig is offered unless the song can never have a trio (no melody); the trio
  // itself is only computed once it is chosen. Default: three voices when you last
  // practised a trio part here.
  const trioOffered = !noMelody && !trioUnavailable(view);
  const drie = trioOffered && (samenzang ?? (isTrioId(lastLineId) ? 'drie' : 'twee')) === 'drie';
  const choice = drie ? trioFor(view) : null;
  const trioSel = choice?.chosen
    ? (trioLineById(view, trioId ?? lastTrioId) ?? {
        trio: choice.chosen,
        part: choice.chosen.seed,
      })
    : undefined;
  // Lazy (D32): only when Driestemmig is open and no trio, or no trio with the melody, fits.
  const trioSuggestion =
    choice && !choice.chosen?.melodyFits ? suggestTrioTranspose(song, range) : null;
  // The line the practice links and phrase marks are for: the trio part, else the duet line.
  const activeId = trioSel ? trioSel.trio.parts[trioSel.part].id : line?.id;
  const sections = view.song.sections.map((s) => ({
    id: s.id,
    label: s.label,
    phraseCount: sectionPhrases(view, s, settings.phraseLength).length,
  }));
  const prog = progress ?? [];
  const step = activeId
    ? nextStep(sections, (sid, uk) =>
        prog.find((p) => p.sectionId === sid && p.unitKey === uk && p.harmonyId === activeId),
      )
    : null;
  const q = (extra: Record<string, string>) =>
    new URLSearchParams({ ...(activeId ? { lijn: activeId } : {}), ...extra }).toString();

  /** The first 16 beats: the anchor voice, your voice at full support, and the third trio voice. */
  const playPreview = async (melody: Note[], target: Note[], third?: Note[]) => {
    await audio.unlock();
    // Practice may have left the third voice switched off.
    if (third) audio.setMuted('third', false);
    const span = view.song.sections[0]
      ? {
          start: view.song.sections[0].start,
          end: Math.min(view.song.sections[0].end, view.song.sections[0].start + 16),
        }
      : { start: 0, end: 16 };
    const arr = arrange({
      span,
      melody,
      target,
      third,
      chords: view.chords,
      meter: song.meter,
      bpm: song.bpm,
      tempo: 1,
      countInBeats: 0,
      startNote: false,
      melodyOn: true,
      support: 1,
      accompaniment: 'uit',
      click: false,
    });
    preview.play(arr.events, audio.now() + 0.1, { a4: settings.a4 });
  };
  // A written line that took the melody along an octave (D37) is heard that way too.
  const playLine = () =>
    line
      ? playPreview(
          line.melodyShift
            ? view.melody.map((n) => ({ ...n, pitch: n.pitch + line.melodyShift! }))
            : view.melody,
          line.notes,
        )
      : Promise.resolve();
  const playTrio = () => {
    if (!trioSel) return Promise.resolve();
    const { trio, part } = trioSel;
    return playPreview(
      trio.parts[anchorPart(trio, part)].notes,
      trio.parts[part].notes,
      trio.parts[thirdPart(trio, part)].notes,
    );
  };
  const transposeBy = (t: number) => void saveSong({ ...song, transpose: song.transpose + t });

  return (
    <div>
      <PageHeader
        title={song.title}
        back="/liedjes"
        right={
          <Link
            to={`/liedjes/${song.id}/bewerken`}
            aria-label="Liedje bewerken"
            className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-ui hover:bg-surface-2"
          >
            <Pencil aria-hidden />
          </Link>
        }
      />
      <div className="flex flex-col gap-5 p-4">
        <p className="text-ink-2">
          {song.artist ? `${song.artist} · ` : ''}
          {keyLabel(view.keyName)} · {song.meter[0]}/{song.meter[1]} · {song.bpm} bpm
          {song.stylePreset && STYLE_PRESETS[song.stylePreset]
            ? ` · stijl ${STYLE_PRESETS[song.stylePreset].label}`
            : ''}
        </p>
        {song.notesForUser && <Card>{song.notesForUser}</Card>}

        {noMelody ? (
          <>
            <Button
              variant="primary"
              size="lg"
              onClick={() => navigate(`/liedjes/${song.id}/bewerken?stap=melodie`)}
            >
              Melodie inzingen
            </Button>
            <p className="text-ink-2">Driestemmig kan zodra het lied een melodie heeft.</p>
          </>
        ) : (
          <>
            {step && (
              <Link
                to={`/oefenen/${song.id}/${step.sectionId}?${q({ eenheid: step.unitKey, modus: step.mode })}`}
                className="flex min-h-16 items-center gap-3 rounded-ui bg-accent p-4 text-on-accent"
              >
                <Play aria-hidden size={28} />
                <span>
                  <span className="block text-xl font-bold">Oefenen</span>
                  <span className="block">{step.reason}</span>
                </span>
              </Link>
            )}
            <div className="flex flex-wrap gap-2">
              <Link
                className="inline-flex min-h-12 items-center rounded-ui border border-line px-4 font-semibold"
                to={`/oefenen/${song.id}/${sections[0]?.id}?${q({ eenheid: 'lied', modus: 'doorloop' })}`}
              >
                Hele lied doorlopen
              </Link>
              <Link
                className="inline-flex min-h-12 items-center rounded-ui border border-line px-4 font-semibold"
                to={`/oefenen/${song.id}/${sections[0]?.id}?${new URLSearchParams({ eenheid: 'p0', modus: 'vrij' }).toString()}`}
              >
                Vrij improviseren
              </Link>
            </div>
            {trioOffered && (
              <Segmented<Samenzang>
                label="Samenzang"
                value={drie ? 'drie' : 'twee'}
                options={[
                  { value: 'twee', label: 'Tweestemmig' },
                  { value: 'drie', label: 'Driestemmig' },
                ]}
                onChange={setSamenzang}
              />
            )}
            {!drie && suggestion !== null && (
              <Card>
                <p>
                  Voor jouw bereik ligt de tweede stem het fijnst in{' '}
                  {keyLabel(transposeKey(song.key, song.transpose + suggestion))} (
                  {suggestion > 0 ? '+' : ''}
                  {suggestion} halve tonen).
                </p>
                <Button className="mt-2" onClick={() => transposeBy(suggestion)}>
                  Zo transponeren
                </Button>
              </Card>
            )}
            {!drie && (
              <Segmented<Placement>
                label="Tweede stem boven of onder de melodie"
                value={song.placement ?? view.placement}
                options={[
                  { value: 'onder', label: 'Onder' },
                  { value: 'boven', label: 'Boven' },
                ]}
                onChange={(v) => void saveSong({ ...song, placement: v })}
              />
            )}
          </>
        )}

        {choice && (
          <TrioCard
            view={view}
            song={song}
            choice={choice}
            sel={trioSel}
            suggestion={trioSuggestion}
            rangeText={`${noteName(profile.lowest, false, true)}–${noteName(profile.highest, false, true)}`}
            onSelect={setTrioId}
            onPlay={() => void playTrio()}
            onTranspose={transposeBy}
          />
        )}

        {!noMelody && !drie && (
          <section aria-labelledby="lijnen">
            <h2 id="lijnen" className="mb-2 text-lg font-bold">
              Tweede stemmen
            </h2>
            <ul className="flex flex-col gap-2">
              {lines.map((l) => {
                const lvl = l.level ?? KIND_LEVEL[l.kind];
                const selected = l.id === line?.id;
                return (
                  <li key={l.id}>
                    <button
                      type="button"
                      onClick={() => setLineId(l.id)}
                      aria-pressed={selected}
                      className={`w-full rounded-ui bg-surface px-4 py-3 text-left ${selected ? 'border-2 border-accent' : 'border border-line'}`}
                    >
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="inline-flex flex-wrap items-center gap-x-2 font-bold">
                          {l.name}
                          {selected && <Chosen />}
                        </span>
                        <span className="text-sm text-ink-2">
                          Niveau {lvl} · {LEVEL_NAMES[lvl]}
                        </span>
                      </span>
                      <span className="block text-ink-2">
                        {l.source === 'auteur'
                          ? 'Uitgeschreven tweede stem.'
                          : l.source === 'engine'
                            ? (l.explain ?? KIND_EXPLAIN[l.kind])
                            : l.source === 'ingezongen'
                              ? 'Door jou ingezongen.'
                              : 'Geïmporteerd.'}
                      </span>
                      {l.remarks?.map((r) => (
                        <span key={r} className="block text-sm text-ink-2">
                          {r}
                        </span>
                      ))}
                    </button>
                  </li>
                );
              })}
            </ul>
            {line && (
              <Button className="mt-2" onClick={() => void playLine()}>
                <Volume2 aria-hidden size={20} /> Luister naar {line.name}
              </Button>
            )}
          </section>
        )}

        {!noMelody && (
          <section aria-labelledby="secties">
            <h2 id="secties" className="mb-2 text-lg font-bold">
              Secties
            </h2>
            <ul className="flex flex-col gap-2">
              {sections.map((s) => {
                const ps = Array.from({ length: s.phraseCount }, (_, i) =>
                  prog.find(
                    (p) =>
                      p.sectionId === s.id && p.unitKey === `p${i}` && p.harmonyId === activeId,
                  ),
                );
                const done = ps.filter((p) => p?.mastered).length;
                return (
                  <li key={s.id}>
                    <Card className="flex flex-col gap-2">
                      <div className="flex items-baseline justify-between">
                        <h3 className="font-bold">{s.label}</h3>
                        <span className="text-sm text-ink-2">
                          {done} van {s.phraseCount} frases beheerst
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {ps.map((p, i) => (
                          <Link
                            key={i}
                            to={`/oefenen/${song.id}/${s.id}?${q({ eenheid: `p${i}`, modus: 'oefen' })}`}
                            className="inline-flex min-h-12 min-w-12 items-center justify-center gap-1 rounded-ui border border-line px-3 font-semibold"
                            aria-label={`Frase ${i + 1}${p?.mastered ? ', beheerst' : p?.bestScore ? `, beste score ${p.bestScore}` : ''}`}
                          >
                            {p?.mastered ? (
                              <VerdictMark verdict="raak" size={16} />
                            ) : p?.bestScore ? (
                              <VerdictMark
                                verdict={p.bestScore >= 60 ? 'bijna' : 'nog-eens'}
                                size={16}
                              />
                            ) : null}
                            {i + 1}
                          </Link>
                        ))}
                        <Link
                          to={`/oefenen/${song.id}/${s.id}?${q({ eenheid: 'sectie', modus: 'doorloop' })}`}
                          className="inline-flex min-h-12 items-center rounded-ui border border-line px-3 font-semibold"
                        >
                          Doorlopen
                        </Link>
                      </div>
                    </Card>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {song.credits && <p className="text-sm text-ink-2">{song.credits}</p>}

        {song.origin === 'eigen' && (
          <div>
            {confirmDelete ? (
              <div className="flex flex-wrap items-center gap-2">
                <span>Liedje en alle opnames wissen?</span>
                <Button
                  variant="danger"
                  onClick={() => void deleteSong(song.id).then(() => navigate('/liedjes'))}
                >
                  Ja, wissen
                </Button>
                <Button onClick={() => setConfirmDelete(false)}>Nee</Button>
              </div>
            ) : (
              <Button variant="ghost" onClick={() => setConfirmDelete(true)}>
                <Trash2 aria-hidden size={18} /> Liedje verwijderen
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Driestemmig (D32–D35): the trio the app chose for your range, why, and the part
 * you sing; or why no trio fits and a key where one does.
 */
function TrioCard({
  view,
  song,
  choice,
  sel,
  suggestion,
  rangeText,
  onSelect,
  onPlay,
  onTranspose,
}: {
  view: SongView;
  song: { key: string; transpose: number };
  choice: TrioChoice;
  sel: { trio: Trio; part: TrioPart } | undefined;
  suggestion: { transpose: number; melodyFits: boolean } | null;
  rangeText: string;
  onSelect: (id: string) => void;
  onPlay: () => void;
  onTranspose: (t: number) => void;
}) {
  const here = keyLabel(view.keyName);
  const there = suggestion
    ? keyLabel(transposeKey(song.key, song.transpose + suggestion.transpose))
    : '';
  const transposeButton = suggestion && (
    <Button className="mt-2" onClick={() => onTranspose(suggestion.transpose)}>
      Zo transponeren
    </Button>
  );

  if (!sel)
    return (
      <section aria-labelledby="trio">
        <h2 id="trio" className="mb-2 text-lg font-bold">
          Driestemmig
        </h2>
        <Card>
          {suggestion ? (
            <>
              <p>
                Driestemmig past nog niet in je bereik in {here}. In {there}{' '}
                {suggestion.melodyFits
                  ? 'liggen alle drie de stemmen goed.'
                  : 'liggen beide stemmen goed; de melodie ligt dan buiten je bereik.'}
              </p>
              {transposeButton}
            </>
          ) : (
            <p>Voor drie stemmen is je bereik in dit lied te smal. Tweestemmig kan wel.</p>
          )}
        </Card>
      </section>
    );

  const { trio, part } = sel;
  const spec = VOICINGS[trio.voicing];
  const others = choice.fitting.filter((t) => t.voicing !== trio.voicing);
  // Sung notes may lie up to two semitones out (D33): say so, as the duet lines do.
  const nearly = outOfRangeTail(sungOutOfRange(trio, view.range));
  return (
    <section aria-labelledby="trio" className="flex flex-col gap-3">
      <h2 id="trio" className="text-lg font-bold">
        Driestemmig · {spec.label}
      </h2>
      <Card className="flex flex-col gap-2">
        <p>{spec.explain}</p>
        <p className="text-ink-2">
          {trio.melodyFits
            ? `Gekozen voor jouw bereik (${rangeText}): zo liggen alle drie de stemmen erin${nearly}.`
            : `Gekozen voor jouw bereik (${rangeText}): zo liggen beide stemmen erin${nearly}. De melodie ligt in ${here} buiten je bereik.`}
        </p>
        {trio.melodyShift !== 0 && (
          <p className="text-ink-2">
            De melodie klinkt hier een octaaf {trio.melodyShift < 0 ? 'lager' : 'hoger'}, zodat de
            drie stemmen samen in je bereik liggen.
          </p>
        )}
      </Card>
      {!choice.chosen?.melodyFits && suggestion?.melodyFits && (
        <Card>
          <p>In {there} kun je ook de melodie zingen.</p>
          {transposeButton}
        </Card>
      )}
      <div>
        <h3 id="jij-zingt" className="mb-2 font-bold">
          Jij zingt
        </h3>
        <ul aria-labelledby="jij-zingt" className="flex flex-col gap-2">
          {trio.order.map((p) => {
            const l = trio.parts[p];
            const selected = p === part;
            // The melody you cannot reach stays visible, with its reason, but cannot be chosen.
            const outOfRange = p === 'melodie' && !trio.melodyFits;
            const lvl = l.level ?? KIND_LEVEL[l.kind];
            return (
              <li key={l.id}>
                <button
                  type="button"
                  onClick={() => !outOfRange && onSelect(l.id)}
                  aria-pressed={selected}
                  aria-disabled={outOfRange || undefined}
                  className={`w-full rounded-ui bg-surface px-4 py-3 text-left ${
                    selected
                      ? 'border-2 border-accent'
                      : outOfRange
                        ? 'cursor-not-allowed border border-dashed border-line'
                        : 'border border-line'
                  }`}
                >
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="inline-flex flex-wrap items-center gap-x-2 font-bold">
                      {l.name}
                      {selected && <Chosen />}
                    </span>
                    {p !== 'melodie' && (
                      <span className="text-sm text-ink-2">
                        Niveau {lvl} · {LEVEL_NAMES[lvl]}
                      </span>
                    )}
                  </span>
                  <span className="block text-ink-2">
                    {outOfRange ? `Ligt in ${here} buiten je bereik.` : l.explain}
                  </span>
                  {!outOfRange &&
                    l.remarks?.map((r) => (
                      <span key={r} className="block text-sm text-ink-2">
                        {r}
                      </span>
                    ))}
                </button>
              </li>
            );
          })}
        </ul>
        <Button className="mt-2" onClick={onPlay}>
          <Volume2 aria-hidden size={20} /> Luister naar het trio
        </Button>
      </div>
      {others.length > 0 && (
        <details>
          <summary className="min-h-12 cursor-pointer py-3 font-semibold">Andere ligging</summary>
          <p className="text-ink-2">Past ook:</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {others.map((t) => (
              <Button key={t.id} onClick={() => onSelect(`${t.id}:${part}`)}>
                {VOICINGS[t.voicing].label}
              </Button>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}
