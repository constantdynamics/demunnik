/**
 * Lied: sections, levels/lines, best scores and start buttons.
 */
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Pencil, Play, Trash2, Volume2 } from 'lucide-react';
import { Button, Card, PageHeader, Segmented, VerdictMark } from '../../components/ui';
import { KIND_EXPLAIN, KIND_LEVEL, suggestTranspose } from '../../domain/harmony';
import { nextStep } from '../../domain/progress';
import {
  presetStyle,
  sectionPhrases,
  songView,
  STYLE_PRESETS,
  suggestedLine,
} from '../../domain/songview';
import { keyLabel, parseKey, transposeChordSymbol, transposeKey } from '../../domain/theory';
import { transposeNotes } from '../../domain/timeline';
import type { Placement } from '../../domain/types';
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
  const lastLineId = [...(progress ?? [])].sort((a, b) =>
    (b.lastAt ?? '').localeCompare(a.lastAt ?? ''),
  )[0]?.harmonyId;
  const line = lines.find((l) => l.id === (lineId ?? lastLineId)) ?? suggestedLine(view);
  const sections = view.song.sections.map((s) => ({
    id: s.id,
    label: s.label,
    phraseCount: sectionPhrases(view, s, settings.phraseLength).length,
  }));
  const prog = progress ?? [];
  const step = line
    ? nextStep(sections, (sid, uk) =>
        prog.find((p) => p.sectionId === sid && p.unitKey === uk && p.harmonyId === line.id),
      )
    : null;
  const q = (extra: Record<string, string>) =>
    new URLSearchParams({ ...(line ? { lijn: line.id } : {}), ...extra }).toString();
  const noMelody = !song.melody.length;

  const playLine = async () => {
    if (!line) return;
    await audio.unlock();
    const span = view.song.sections[0]
      ? {
          start: view.song.sections[0].start,
          end: Math.min(view.song.sections[0].end, view.song.sections[0].start + 16),
        }
      : { start: 0, end: 16 };
    const arr = arrange({
      span,
      melody: view.melody,
      target: line.notes,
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
          <Button
            variant="primary"
            size="lg"
            onClick={() => navigate(`/liedjes/${song.id}/bewerken?stap=melodie`)}
          >
            Melodie inzingen
          </Button>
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
            {suggestion !== null && (
              <Card>
                <p>
                  Voor jouw bereik ligt de tweede stem het fijnst in{' '}
                  {keyLabel(transposeKey(song.key, song.transpose + suggestion))} (
                  {suggestion > 0 ? '+' : ''}
                  {suggestion} halve tonen).
                </p>
                <Button
                  className="mt-2"
                  onClick={() => void saveSong({ ...song, transpose: song.transpose + suggestion })}
                >
                  Zo transponeren
                </Button>
              </Card>
            )}
            <Segmented<Placement>
              label="Tweede stem boven of onder de melodie"
              value={song.placement ?? view.placement}
              options={[
                { value: 'onder', label: 'Onder' },
                { value: 'boven', label: 'Boven' },
              ]}
              onChange={(v) => void saveSong({ ...song, placement: v })}
            />
          </>
        )}

        {!noMelody && (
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
                      className={`w-full rounded-ui border bg-surface px-4 py-3 text-left ${selected ? 'border-accent' : 'border-line'}`}
                    >
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="font-bold">{l.name}</span>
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
                      p.sectionId === s.id && p.unitKey === `p${i}` && p.harmonyId === line?.id,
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
