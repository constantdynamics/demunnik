/**
 * Volumepaneel (D36): per voice a switch that turns it on or off with one tap,
 * large minus and plus buttons (steps of 10 %) and a slider, up to 150 %. While
 * the app plays it sits under the note lane (on the right in landscape) and
 * changes the sound at once, without pausing; in the settings sheet it shows all
 * voices. Every change is stored for all songs.
 */
import { useId, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, Minus, Plus, Volume2, VolumeX } from 'lucide-react';
import type { Settings } from '../../domain/types';
import { DEFAULT_SETTINGS, MIN_AUDIBLE_VOLUME } from '../../store/app';

export const VOLUME_MAX = 1.5;
export const VOLUME_STEP = 0.1;

type Simple = 'melody' | 'accomp' | 'cue';

const pct = (v: number) => `${Math.round(v * 100)}%`;
const clamp = (v: number, min: number) =>
  Math.min(VOLUME_MAX, Math.max(min, Math.round(v * 100) / 100));

interface Row {
  id: string;
  label: string;
  note?: string;
  on: boolean;
  value: number;
  min: number;
  /** No switch (the third voice in speaker mode: nothing sounds while you sing). */
  noSwitch?: boolean;
  onToggle: (on: boolean) => void;
  onValue: (v: number) => void;
  describedBy?: string;
  after?: ReactNode;
}

export interface MixerProps {
  settings: Settings;
  updateSettings: (p: Partial<Settings>) => void;
  /** The voice on the melody bus: "Melodie", or in a trio the voice that anchors yours. */
  melodyLabel: string;
  /** Your own line; absent in free mode (no line). */
  own?: { on: boolean; note: string; onToggle: (on: boolean) => void };
  /** The third trio voice; `quiet` when its slider is below the "off" threshold (D35). */
  third?: {
    on: boolean;
    name: string;
    quiet: boolean;
    noSwitch: boolean;
    onToggle: (on: boolean) => void;
    /** The level heard now when it differs from the stored one (the example, D35). */
    value?: number;
  };
  /** Piano or guitar accompaniment is chosen. */
  accompaniment: boolean;
  /** While the app plays: two voices, or all of them when opened. */
  live?: boolean;
  /** One line under the title (speaker mode). */
  note?: string;
}

export function Mixer({
  settings,
  updateSettings,
  melodyLabel,
  own,
  third,
  accompaniment,
  live = false,
  note,
}: MixerProps) {
  const [said, setSaid] = useState('');
  const listId = useId();
  const v = settings.volumes;
  const open = !live || !!settings.mixerOpen;

  const setVolumes = (p: Partial<Settings['volumes']>) =>
    updateSettings({ volumes: { ...v, ...p } });

  /** A plain voice: off is volume 0; on brings back the volume it had. */
  const simple = (key: Simple, label: string): Row => {
    const value = v[key];
    const set = (x: number) =>
      setVolumes(
        key === 'cue' ? { cue: x, click: x } : ({ [key]: x } as Partial<Settings['volumes']>),
      );
    return {
      id: key,
      label,
      on: value > 0,
      value,
      min: 0,
      onToggle: (on) => {
        if (on) {
          const back = settings.volumesOff?.[key] ?? DEFAULT_SETTINGS.volumes[key];
          set(back > 0 ? back : DEFAULT_SETTINGS.volumes[key]);
        } else
          updateSettings({
            volumes: { ...v, ...(key === 'cue' ? { cue: 0, click: 0 } : { [key]: 0 }) },
            volumesOff: { ...settings.volumesOff, [key]: value },
          });
      },
      onValue: set,
    };
  };

  const rows: Row[] = [simple('melody', melodyLabel)];
  if (own)
    rows.push({
      id: 'support',
      label: 'Jouw stem',
      note: own.note,
      on: own.on,
      value: v.support,
      min: MIN_AUDIBLE_VOLUME,
      onToggle: own.onToggle,
      onValue: (x) => setVolumes({ support: x }),
    });
  if (third)
    rows.push({
      id: 'third',
      label: 'Derde stem',
      note: third.name,
      on: third.on,
      value: third.value ?? v.third,
      min: 0,
      noSwitch: third.noSwitch,
      onToggle: third.onToggle,
      onValue: (x) => setVolumes({ third: x }),
      describedBy: third.quiet ? 'derde-stem-zacht' : undefined,
      // Always mounted, so a screen reader hears the hint the moment the slider gets
      // there (4.1.3). Not in speaker mode: nothing sounds while you sing.
      after: (
        <div role="status" className="text-sm text-ink-2">
          {third.quiet && (
            <p id="derde-stem-zacht" className="mt-1">
              Zo zacht telt de derde stem als uit: een Raak telt dan niet mee voor beheersen.
            </p>
          )}
        </div>
      ),
    });
  if (accompaniment) rows.push(simple('accomp', 'Begeleiding'));
  rows.push(simple('cue', 'Inzetnoot en tik'), {
    // The whole app: softer and louder, never off (a silent app helps nobody).
    id: 'master',
    label: 'Totaal',
    on: true,
    value: v.master,
    min: MIN_AUDIBLE_VOLUME,
    noSwitch: true,
    onToggle: () => {},
    onValue: (x) => setVolumes({ master: x }),
  });

  const shown = open ? rows : rows.filter((r) => r.id === 'melody' || r.id === 'support');

  const step = (r: Row, dir: 1 | -1) => {
    // At a limit the button stays focusable (aria-disabled) and does nothing.
    if (dir < 0 ? r.value <= r.min + 1e-9 : r.value >= VOLUME_MAX - 1e-9) return;
    const x = clamp(r.value + dir * VOLUME_STEP, r.min);
    r.onValue(x);
    setSaid(`${r.label} ${pct(x)}`);
  };

  return (
    <div data-mixer className="flex flex-col gap-2">
      {live && (
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-bold">Volume</h2>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => updateSettings({ mixerOpen: !open })}
            className="inline-flex min-h-12 items-center gap-1 rounded-ui px-3 font-semibold hover:bg-surface-2"
          >
            {open ? 'Minder' : 'Alle stemmen'}
            {open ? <ChevronUp size={18} aria-hidden /> : <ChevronDown size={18} aria-hidden />}
          </button>
        </div>
      )}
      {note && <p className="text-sm text-ink-2">{note}</p>}
      <ul id={listId} className="flex flex-col gap-2">
        {shown.map((r) => (
          <li key={r.id}>
            <MixerRow row={r} slider={open} onStep={step} />
            {open && r.after}
          </li>
        ))}
      </ul>
      <p className="sr-only" role="status">
        {said}
      </p>
    </div>
  );
}

function MixerRow({
  row: r,
  slider,
  onStep,
}: {
  row: Row;
  slider: boolean;
  onStep: (r: Row, dir: 1 | -1) => void;
}) {
  const sliderId = useId();
  const atMin = r.value <= r.min + 1e-9;
  const atMax = r.value >= VOLUME_MAX - 1e-9;
  // The name of the switch and the slider is the visible label (2.5.3); aan/uit is
  // the state, also given by aria-checked and the icon, never by colour alone.
  const name = r.noSwitch ? (
    <span className="flex min-h-12 items-center px-1 font-semibold">{r.label}</span>
  ) : (
    <button
      type="button"
      role="switch"
      aria-checked={r.on}
      onClick={() => r.onToggle(!r.on)}
      className="flex min-h-12 w-full min-w-0 items-center gap-2 rounded-ui px-2 text-left font-semibold hover:bg-surface-2"
    >
      {r.on ? (
        <Volume2 size={18} aria-hidden className="shrink-0" />
      ) : (
        <VolumeX size={18} aria-hidden className="shrink-0" />
      )}
      <span className="min-w-0 truncate">{r.label}</span>
    </button>
  );
  // Under the name: aan/uit in words, then what it means right now (e.g. the support level).
  const below = (
    <p className="truncate px-2 text-sm text-ink-2">
      {!r.noSwitch && <span aria-hidden>{r.on ? 'aan' : 'uit'}</span>}
      {!r.noSwitch && r.note && <span aria-hidden> · </span>}
      {r.note}
    </p>
  );
  // aria-disabled, not disabled: a disabled button would drop the focus to the page,
  // and the next Space would pause the take.
  const big =
    'inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-ui border border-line bg-surface-2 aria-disabled:opacity-40';
  const minus = (
    <button
      type="button"
      aria-label={`${r.label} zachter`}
      aria-disabled={atMin}
      onClick={() => onStep(r, -1)}
      className={big}
    >
      <Minus aria-hidden />
    </button>
  );
  const plus = (
    <button
      type="button"
      aria-label={`${r.label} luider`}
      aria-disabled={atMax}
      onClick={() => onStep(r, 1)}
      className={big}
    >
      <Plus aria-hidden />
    </button>
  );
  const value = (
    <span aria-hidden className="w-12 shrink-0 text-center font-semibold tabular-nums">
      {pct(r.value)}
    </span>
  );
  return (
    <div className="rounded-ui border border-line px-2 py-1">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          {name}
          {below}
        </div>
        {!slider && (
          <>
            {minus}
            {value}
            {plus}
          </>
        )}
        {slider && value}
      </div>
      {slider && (
        <div className="flex items-center gap-2 pb-1">
          {minus}
          <label htmlFor={sliderId} className="sr-only">
            {r.label}
          </label>
          <input
            id={sliderId}
            type="range"
            min={r.min}
            max={VOLUME_MAX}
            step={0.05}
            value={r.value}
            aria-valuetext={pct(r.value)}
            aria-describedby={r.describedBy}
            onChange={(e) => r.onValue(clamp(Number(e.target.value), r.min))}
            className="h-12 min-w-0 flex-1 accent-[var(--accent)]"
          />
          {plus}
        </div>
      )}
    </div>
  );
}
