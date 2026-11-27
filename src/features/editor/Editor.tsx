/**
 * Lied bewerken: notes, chords per bar, sections, own lines and transposing.
 */
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ChevronDown, ChevronUp, Minus, Plus, Scissors, Trash2 } from 'lucide-react';
import {
  Button,
  Card,
  IconButton,
  PageHeader,
  Segmented,
  Sheet,
  Toggle,
} from '../../components/ui';
import { parseNotation, stripMelisma, toNotation } from '../../content/notation';
import { explainLine } from '../../domain/explain';
import { validateLine } from '../../domain/harmony';
import { autoSections } from '../../domain/phrasing';
import { songView, STYLE_PRESETS } from '../../domain/songview';
import {
  barBeats,
  chordDisplay,
  diatonicChords,
  keyLabel,
  noteName,
  parseChord,
  parseKey,
} from '../../domain/theory';
import { chordAt, songEnd } from '../../domain/timeline';
import type { ChordEvent, Note, Section, Song } from '../../domain/types';
import { uid } from '../../lib/clock';
import { useApp } from '../../store/app';
import { SingIn } from '../import/SingIn';

type Tab = 'algemeen' | 'melodie' | 'akkoorden' | 'secties' | 'stemmen';

export default function Editor() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const { songs, saveSong, profile } = useApp();
  const original = songs.find((s) => s.id === id);
  const [draft, setDraft] = useState<Song | null>(original ? structuredClone(original) : null);
  const [tab, setTab] = useState<Tab>(params.get('stap') === 'melodie' ? 'melodie' : 'algemeen');
  const [saved, setSaved] = useState(false);
  const navigate = useNavigate();
  if (!draft)
    return (
      <div className="p-6">
        <p>Dit liedje bestaat niet.</p>
        <Link to="/liedjes" className="inline-flex min-h-12 items-center underline">
          Naar de liedjes
        </Link>
      </div>
    );
  const update = (p: Partial<Song>) => {
    setDraft({ ...draft, ...p });
    setSaved(false);
  };
  const save = async () => {
    const end = songEnd(draft);
    let sections = draft.sections;
    if (!sections.length)
      sections = draft.melody.length
        ? autoSections(draft)
        : [{ id: 'heel', label: 'Heel lied', start: 0, end, phrases: [] }];
    // Stretch the last section to the end of the material.
    if (sections.length && sections[sections.length - 1].end < end)
      sections = sections.map((s, i) => (i === sections.length - 1 ? { ...s, end } : s));
    await saveSong({ ...draft, sections });
    setSaved(true);
  };

  return (
    <div>
      <PageHeader
        title={`Bewerken: ${draft.title}`}
        back={`/liedjes/${draft.id}`}
        right={
          <Button variant="primary" onClick={() => void save()}>
            {saved ? 'Bewaard' : 'Bewaar'}
          </Button>
        }
      />
      <div className="flex flex-col gap-4 p-4">
        <div className="flex gap-1 overflow-x-auto" role="tablist" aria-label="Onderdelen">
          {(['algemeen', 'melodie', 'akkoorden', 'secties', 'stemmen'] as Tab[]).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`min-h-12 rounded-ui px-4 font-semibold capitalize ${tab === t ? 'bg-accent text-on-accent' : 'bg-surface-2'}`}
            >
              {t}
            </button>
          ))}
        </div>
        {tab === 'algemeen' && <General draft={draft} update={update} />}
        {tab === 'melodie' && <MelodyTab draft={draft} update={update} />}
        {tab === 'akkoorden' && <ChordsTab draft={draft} update={update} />}
        {tab === 'secties' && <SectionsTab draft={draft} update={update} />}
        {tab === 'stemmen' && (
          <LinesTab
            draft={draft}
            update={update}
            range={{ lowest: profile.lowest, highest: profile.highest }}
          />
        )}
        {saved && (
          <Button variant="primary" onClick={() => navigate(`/liedjes/${draft.id}`)}>
            Naar het liedje
          </Button>
        )}
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm font-semibold text-ink-2">{label}</span>
      {children}
    </label>
  );
}

const inputCls = 'min-h-12 rounded-ui border border-line bg-surface px-3';

function General({ draft, update }: { draft: Song; update: (p: Partial<Song>) => void }) {
  return (
    <Card className="flex flex-col gap-3">
      <Field label="Titel">
        <input
          className={inputCls}
          value={draft.title}
          onChange={(e) => update({ title: e.target.value })}
        />
      </Field>
      <Field label="Artiest">
        <input
          className={inputCls}
          value={draft.artist ?? ''}
          onChange={(e) => update({ artist: e.target.value || undefined })}
        />
      </Field>
      <Field label="Toonsoort (bijv. G, Am, Bb)">
        <input
          className={inputCls}
          value={draft.key}
          onChange={(e) => update({ key: e.target.value })}
        />
      </Field>
      <p className="text-sm text-ink-2">{keyLabel(draft.key)}</p>
      <Segmented
        label="Maatsoort"
        value={`${draft.meter[0]}/${draft.meter[1]}`}
        options={['2/4', '3/4', '4/4', '6/8'].map((m) => ({ value: m, label: m }))}
        onChange={(v) => update({ meter: v.split('/').map(Number) as [number, number] })}
      />
      <Field label={`Tempo: ${draft.bpm} bpm`}>
        <input
          type="range"
          min={40}
          max={200}
          value={draft.bpm}
          onChange={(e) => update({ bpm: Number(e.target.value) })}
          className="h-12 accent-[var(--accent)]"
        />
      </Field>
      <div className="flex items-center gap-2">
        <span className="font-semibold">
          Transponeren: {draft.transpose > 0 ? '+' : ''}
          {draft.transpose}
        </span>
        <IconButton
          label="Halve toon lager"
          onClick={() => update({ transpose: draft.transpose - 1 })}
        >
          <Minus aria-hidden />
        </IconButton>
        <IconButton
          label="Halve toon hoger"
          onClick={() => update({ transpose: draft.transpose + 1 })}
        >
          <Plus aria-hidden />
        </IconButton>
      </div>
      <Field label="Stijl van de tweede stem">
        <select
          className={inputCls}
          value={draft.stylePreset ?? ''}
          onChange={(e) => update({ stylePreset: e.target.value || undefined })}
        >
          <option value="">Automatisch</option>
          {Object.entries(STYLE_PRESETS).map(([id, p]) => (
            <option key={id} value={id}>
              {p.label}
            </option>
          ))}
        </select>
      </Field>
    </Card>
  );
}

function MelodyTab({ draft, update }: { draft: Song; update: (p: Partial<Song>) => void }) {
  const [sel, setSel] = useState<number | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const bar = barBeats(draft.meter);
  const notes = draft.melody;
  const key = parseKey(draft.key);
  const setNotes = (ns: Note[]) => update({ melody: [...ns].sort((a, b) => a.start - b.start) });
  const edit = (fn: (n: Note) => Note | null) => {
    if (sel === null) return;
    const next = notes.map((n, i) => (i === sel ? fn(n) : n)).filter((n): n is Note => n !== null);
    setNotes(next);
    if (sel >= next.length) setSel(next.length ? next.length - 1 : null);
  };
  const end = Math.max(bar * 4, songEnd(draft));
  const pitches = notes.map((n) => n.pitch);
  const lo = (pitches.length ? Math.min(...pitches) : 55) - 2;
  const hi = (pitches.length ? Math.max(...pitches) : 72) + 2;
  const pxBeat = 36;
  const rowH = 14;
  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-3">
        <SingIn
          bpm={draft.bpm}
          meter={draft.meter}
          chords={draft.chords}
          label={
            notes.length
              ? 'Zing de melodie opnieuw in (vervangt de noten).'
              : 'Zing de hoofdmelodie in. De akkoorden spelen mee.'
          }
          lengthBars={
            draft.chords.length ? Math.ceil(songEnd({ ...draft, melody: [] }) / bar) : undefined
          }
          onDone={(r) => {
            update({
              melody: r.notes,
              key: draft.melody.length || draft.chords.length ? draft.key : r.key,
            });
            setSel(null);
          }}
        />
      </Card>
      {notes.length > 0 && (
        <Card className="flex flex-col gap-3">
          <h2 className="font-bold">Noten ({notes.length})</h2>
          <div className="overflow-x-auto rounded-ui border border-line">
            <svg
              width={end * pxBeat + 40}
              height={(hi - lo) * rowH + 20}
              role="img"
              aria-label="Pianorol van de melodie. Tik op een noot om hem te kiezen."
            >
              {Array.from({ length: Math.ceil(end / bar) + 1 }, (_, i) => (
                <line
                  key={i}
                  x1={i * bar * pxBeat + 20}
                  x2={i * bar * pxBeat + 20}
                  y1={0}
                  y2={(hi - lo) * rowH + 20}
                  stroke="var(--line)"
                />
              ))}
              {notes.map((n, i) => (
                <rect
                  key={i}
                  x={n.start * pxBeat + 20}
                  y={(hi - n.pitch) * rowH + 4}
                  width={Math.max(4, n.dur * pxBeat - 2)}
                  height={rowH - 2}
                  rx={3}
                  fill={i === sel ? 'var(--accent)' : 'var(--melody)'}
                  onClick={() => setSel(i)}
                  style={{ cursor: 'pointer' }}
                >
                  <title>{`${noteName(n.pitch, key.flats, true)} op tel ${n.start + 1}`}</title>
                </rect>
              ))}
            </svg>
          </div>
          {sel !== null && notes[sel] && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="mr-2 font-semibold">
                {noteName(notes[sel].pitch, key.flats, true)} · tel{' '}
                {Math.round(notes[sel].start * 100) / 100} · {notes[sel].dur} tel
              </span>
              <IconButton
                label="Halve toon hoger"
                onClick={() => edit((n) => ({ ...n, pitch: n.pitch + 1 }))}
              >
                <ChevronUp aria-hidden />
              </IconButton>
              <IconButton
                label="Halve toon lager"
                onClick={() => edit((n) => ({ ...n, pitch: n.pitch - 1 }))}
              >
                <ChevronDown aria-hidden />
              </IconButton>
              <IconButton
                label="Korter"
                onClick={() => edit((n) => ({ ...n, dur: Math.max(0.25, n.dur - 0.25) }))}
              >
                <Minus aria-hidden />
              </IconButton>
              <IconButton label="Langer" onClick={() => edit((n) => ({ ...n, dur: n.dur + 0.25 }))}>
                <Plus aria-hidden />
              </IconButton>
              <IconButton
                label="Splitsen"
                onClick={() => {
                  const n = notes[sel];
                  if (n.dur < 0.5) return;
                  setNotes([
                    ...notes.filter((_, i) => i !== sel),
                    { ...n, dur: n.dur / 2 },
                    { ...n, start: n.start + n.dur / 2, dur: n.dur / 2, lyric: undefined },
                  ]);
                }}
              >
                <Scissors aria-hidden />
              </IconButton>
              <IconButton label="Verwijderen" onClick={() => edit(() => null)}>
                <Trash2 aria-hidden />
              </IconButton>
              <input
                className={`${inputCls} w-28`}
                placeholder="tekst"
                aria-label="Lettergreep bij deze noot"
                value={notes[sel].lyric ?? ''}
                onChange={(e) => edit((n) => ({ ...n, lyric: e.target.value || undefined }))}
              />
            </div>
          )}
          <Button
            variant="ghost"
            onClick={() => {
              setText(toNotation(notes, bar));
              setErr(null);
            }}
          >
            Tekstmodus
          </Button>
          {text !== null && (
            <div className="flex flex-col gap-2">
              <textarea
                className="min-h-40 rounded-ui border border-line bg-surface p-3 font-mono text-base"
                value={text}
                onChange={(e) => setText(e.target.value)}
                aria-label="Noten als tekst"
              />
              <p className="text-sm text-ink-2">
                Per noot: naam en octaaf, dubbele punt, lengte in tellen (G4:2). R:1 is een rust. |
                is een maatstreep.
              </p>
              <Button
                onClick={() => {
                  try {
                    const parsed = stripMelisma(parseNotation(text).notes);
                    const old = notes;
                    setNotes(parsed.map((n, i) => ({ ...n, lyric: old[i]?.lyric })));
                    setText(null);
                  } catch (e) {
                    setErr((e as Error).message);
                  }
                }}
              >
                Toepassen
              </Button>
              {err && <p className="font-semibold text-miss">{err}</p>}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

function ChordsTab({ draft, update }: { draft: Song; update: (p: Partial<Song>) => void }) {
  const bar = barBeats(draft.meter);
  const key = parseKey(draft.key);
  const end = Math.max(songEnd(draft), bar * 8);
  const bars = Math.ceil(end / bar);
  const [pick, setPick] = useState<{ bar: number; half: 0 | 1 } | null>(null);
  const [custom, setCustom] = useState('');
  const suggestions = useMemo(() => diatonicChords(key), [key]);
  const chordsSorted = [...draft.chords].sort((a, b) => a.start - b.start);
  const setChordAt = (start: number, symbol: string | null, endAt: number) => {
    let next = chordsSorted.filter((c) => !(c.start >= start - 1e-6 && c.start < endAt - 1e-6));
    // Keep the chord after this slot unchanged: re-insert the previous chord at endAt if needed.
    const after = chordAt(chordsSorted, endAt);
    if (symbol) next.push({ start, symbol });
    if (after && !next.some((c) => Math.abs(c.start - endAt) < 1e-6) && endAt < end)
      next.push({ start: endAt, symbol: after.symbol });
    next = next
      .sort((a, b) => a.start - b.start)
      .filter((c, i, arr) => i === 0 || arr[i - 1].symbol !== c.symbol);
    update({ chords: next });
  };
  return (
    <Card className="flex flex-col gap-3">
      <p className="text-ink-2">
        Tik op een maat om het akkoord te kiezen. De akkoorden van {keyLabel(draft.key)} staan
        bovenaan.
      </p>
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
        {Array.from({ length: bars }, (_, b) => {
          const startC = chordAt(chordsSorted, b * bar + 1e-6);
          const mid = chordsSorted.find(
            (c) => c.start > b * bar + 1e-6 && c.start < (b + 1) * bar - 1e-6,
          );
          return (
            <button
              key={b}
              type="button"
              onClick={() => setPick({ bar: b, half: 0 })}
              className="min-h-14 rounded-ui border border-line bg-surface px-1 text-center font-semibold"
            >
              <span className="block text-xs text-ink-2">{b + 1}</span>
              {startC ? chordDisplay(startC.symbol) : '–'}
              {mid ? ` ${chordDisplay(mid.symbol)}` : ''}
            </button>
          );
        })}
      </div>
      <Sheet open={!!pick} onClose={() => setPick(null)} title={pick ? `Maat ${pick.bar + 1}` : ''}>
        {pick && (
          <div className="flex flex-col gap-3">
            <Segmented
              label="Deel van de maat"
              value={String(pick.half)}
              options={[
                { value: '0', label: 'Hele maat / eerste helft' },
                { value: '1', label: 'Tweede helft' },
              ]}
              onChange={(v) => setPick({ ...pick, half: Number(v) as 0 | 1 })}
            />
            <div className="flex flex-wrap gap-2">
              {suggestions.map((c) => (
                <Button
                  key={c}
                  onClick={() => {
                    const start = pick.bar * bar + (pick.half ? bar / 2 : 0);
                    setChordAt(start, c, pick.half ? (pick.bar + 1) * bar : (pick.bar + 1) * bar);
                    setPick(null);
                  }}
                >
                  {chordDisplay(c)}
                </Button>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                className={`${inputCls} flex-1`}
                placeholder="Ander akkoord, bijv. D/F#"
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
                aria-label="Ander akkoord"
              />
              <Button
                disabled={!parseChord(custom).valid}
                onClick={() => {
                  const start = pick.bar * bar + (pick.half ? bar / 2 : 0);
                  setChordAt(start, custom.trim(), (pick.bar + 1) * bar);
                  setCustom('');
                  setPick(null);
                }}
              >
                Kies
              </Button>
            </div>
            <Button
              variant="ghost"
              onClick={() => {
                const start = pick.bar * bar;
                setChordAt(start, null, (pick.bar + 1) * bar);
                setPick(null);
              }}
            >
              Akkoord weghalen
            </Button>
          </div>
        )}
      </Sheet>
    </Card>
  );
}

function SectionsTab({ draft, update }: { draft: Song; update: (p: Partial<Song>) => void }) {
  const bar = barBeats(draft.meter);
  const setSection = (i: number, p: Partial<Section>) =>
    update({
      sections: draft.sections.map((s, j) =>
        j === i ? { ...s, ...p, phrases: [], manualPhrases: false } : s,
      ),
    });
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Button
          onClick={() => update({ sections: autoSections(draft) })}
          disabled={!draft.melody.length}
        >
          Automatisch indelen
        </Button>
        <Button
          onClick={() => {
            const end = songEnd(draft);
            const last = draft.sections[draft.sections.length - 1];
            const start = last ? last.end : 0;
            update({
              sections: [
                ...draft.sections,
                {
                  id: uid('sectie'),
                  label: 'Nieuw deel',
                  start,
                  end: Math.max(start + bar * 4, end),
                  phrases: [],
                },
              ],
            });
          }}
        >
          Sectie toevoegen
        </Button>
      </div>
      {draft.sections.map((s, i) => (
        <div key={s.id} className="flex flex-col gap-2 rounded-ui border border-line p-3">
          <input
            className={inputCls}
            value={s.label}
            onChange={(e) => setSection(i, { label: e.target.value })}
            aria-label="Naam van de sectie"
          />
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2">
              Van maat
              <input
                type="number"
                min={1}
                className={`${inputCls} w-20`}
                value={Math.round(s.start / bar) + 1}
                onChange={(e) => setSection(i, { start: (Number(e.target.value) - 1) * bar })}
              />
            </label>
            <label className="flex items-center gap-2">
              tot en met
              <input
                type="number"
                min={1}
                className={`${inputCls} w-20`}
                value={Math.round(s.end / bar)}
                onChange={(e) => setSection(i, { end: Number(e.target.value) * bar })}
              />
            </label>
          </div>
          <Toggle
            label="Samen gezongen (duet)"
            checked={s.together !== false}
            onChange={(v) => setSection(i, { together: v })}
            hint="Uit: hier zingt de melodie solo en zwijgt de tweede stem."
          />
          <Button
            variant="ghost"
            onClick={() => update({ sections: draft.sections.filter((_, j) => j !== i) })}
          >
            <Trash2 aria-hidden size={18} /> Sectie verwijderen
          </Button>
        </div>
      ))}
    </Card>
  );
}

function LinesTab({
  draft,
  update,
  range,
}: {
  draft: Song;
  update: (p: Partial<Song>) => void;
  range: { lowest: number; highest: number };
}) {
  const view = useMemo(() => songView(draft, range), [draft, range]);
  return (
    <div className="flex flex-col gap-3">
      <Card className="flex flex-col gap-3">
        <h2 className="font-bold">Eigen lijn inzingen</h2>
        <p className="text-ink-2">
          Zing bijvoorbeeld de echte tweede stem van de plaat in. De melodie speelt mee.
        </p>
        {draft.melody.length ? (
          <SingIn
            bpm={draft.bpm}
            meter={draft.meter}
            chords={draft.chords}
            playAlong={draft.melody}
            lengthBars={Math.ceil(songEnd(draft) / barBeats(draft.meter))}
            label="Zing jouw tweede stem bij de melodie."
            onDone={(r) => {
              const notes = explainLine(r.notes, draft.melody, draft.chords);
              update({
                harmonies: [
                  ...draft.harmonies,
                  {
                    id: uid('lijn'),
                    kind: 'eigen',
                    source: 'ingezongen',
                    name: `Ingezongen stem ${draft.harmonies.filter((h) => h.source === 'ingezongen').length + 1}`,
                    notes,
                    level: 4,
                  },
                ],
              });
            }}
          />
        ) : (
          <p>Voeg eerst een melodie toe.</p>
        )}
      </Card>
      {draft.harmonies.map((h, i) => {
        const issues = validateLine(
          { ...h, placement: h.placement },
          { melody: draft.melody, chords: draft.chords, key: view.key, meter: draft.meter },
        );
        return (
          <Card key={h.id} className="flex flex-col gap-2">
            <input
              className={inputCls}
              value={h.name ?? ''}
              onChange={(e) =>
                update({
                  harmonies: draft.harmonies.map((x, j) =>
                    j === i ? { ...x, name: e.target.value } : x,
                  ),
                })
              }
              aria-label="Naam van de lijn"
            />
            <p className="text-ink-2">
              {h.notes.length} noten · {h.source}
              {issues.length
                ? ` · ${issues.filter((x) => x.severity === 'fout').length} fouten, ${issues.filter((x) => x.severity === 'waarschuwing').length} aandachtspunten`
                : ' · volgt de regels'}
            </p>
            {issues.slice(0, 4).map((x, k) => (
              <p key={k} className="text-sm text-ink-2">
                {x.message}
              </p>
            ))}
            {h.source !== 'auteur' && (
              <Button
                variant="ghost"
                onClick={() => update({ harmonies: draft.harmonies.filter((_, j) => j !== i) })}
              >
                <Trash2 aria-hidden size={18} /> Lijn verwijderen
              </Button>
            )}
          </Card>
        );
      })}
    </div>
  );
}

export type { ChordEvent };
