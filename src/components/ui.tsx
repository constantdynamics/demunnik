/**
 * Small UI kit: one icon set (lucide), one corner radius, ≥ 48 px touch
 * targets (primary 56 px), accessible names on icon buttons.
 */
import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Check, X } from 'lucide-react';
import type { Verdict } from '../domain/types';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

const variantClass: Record<Variant, string> = {
  primary: 'bg-accent text-on-accent hover:bg-accent-strong',
  secondary: 'bg-surface-2 text-ink border border-line hover:border-ink-2',
  ghost: 'bg-transparent text-ink hover:bg-surface-2',
  danger: 'bg-transparent text-miss border border-miss hover:bg-surface-2',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  className = '',
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'md' | 'lg' }) {
  return (
    <button
      type="button"
      className={`inline-flex items-center justify-center gap-2 rounded-ui px-5 font-semibold transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
        size === 'lg' ? 'min-h-14 text-lg' : 'min-h-12'
      } ${variantClass[variant]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export function IconButton({
  label,
  children,
  className = '',
  size = 48,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; size?: number }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`inline-flex items-center justify-center rounded-ui text-ink hover:bg-surface-2 disabled:opacity-40 ${className}`}
      style={{ minWidth: size, minHeight: size }}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-ui border border-line bg-surface p-4 ${className}`}>{children}</div>
  );
}

export function PageHeader({
  title,
  back,
  right,
}: {
  title: string;
  back?: string;
  right?: ReactNode;
}) {
  return (
    <header className="safe-top sticky top-0 z-10 flex items-center gap-1 border-b border-line bg-bg px-2 py-2">
      {back ? (
        <Link
          to={back}
          aria-label="Terug"
          className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-ui hover:bg-surface-2"
        >
          <ArrowLeft aria-hidden size={24} />
        </Link>
      ) : (
        <span className="w-2" />
      )}
      <h1 className="flex-1 truncate text-xl font-bold">{title}</h1>
      {right}
    </header>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  const id = useId();
  return (
    <div role="radiogroup" aria-labelledby={id} className="flex flex-col gap-2">
      <span id={id} className="text-sm font-semibold text-ink-2">
        {label}
      </span>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={value === o.value}
            onClick={() => onChange(o.value)}
            className={`min-h-12 rounded-ui border px-4 font-semibold ${
              value === o.value
                ? 'border-accent bg-accent text-on-accent'
                : 'border-line bg-surface text-ink'
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  format,
  describedBy,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  /** Id of a hint that belongs to the slider (aria-describedby). */
  describedBy?: string;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between text-sm font-semibold text-ink-2">
        <label htmlFor={id}>{label}</label>
        <span aria-hidden>{format ? format(value) : value}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={format ? format(value) : String(value)}
        aria-describedby={describedBy}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-12 w-full accent-[var(--accent)]"
      />
    </div>
  );
}

export function Toggle({
  label,
  checked,
  onChange,
  hint,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  hint?: string;
}) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex min-h-12 cursor-pointer items-center justify-between gap-4">
      <span>
        <span className="font-semibold">{label}</span>
        {hint && <span className="block text-sm text-ink-2">{hint}</span>}
      </span>
      <input
        id={id}
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-6 w-11 accent-[var(--accent)]"
      />
    </label>
  );
}

export function Sheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className="m-0 mt-auto max-h-[85vh] w-full max-w-none overflow-y-auto rounded-t-2xl border border-line bg-surface p-0 text-ink backdrop:bg-black/50 sm:m-auto sm:max-w-lg sm:rounded-2xl"
    >
      <div className="safe-bottom p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold">{title}</h2>
          <IconButton label="Sluiten" onClick={onClose}>
            <X aria-hidden />
          </IconButton>
        </div>
        {children}
      </div>
    </dialog>
  );
}

/**
 * The chosen line or trio part: an icon plus the word, never a symbol or colour
 * alone. Put it inside the button that carries `aria-pressed`.
 */
export function Chosen() {
  return (
    <span className="inline-flex items-center gap-1 text-sm">
      <Check size={16} aria-hidden />
      Gekozen
    </span>
  );
}

/** Verdict shown by word, shape and colour: filled, half-filled, open circle. */
export function VerdictMark({ verdict, size = 28 }: { verdict: Verdict; size?: number }) {
  const color =
    verdict === 'raak' ? 'var(--good)' : verdict === 'bijna' ? 'var(--near)' : 'var(--miss)';
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      {verdict === 'raak' && <circle cx="12" cy="12" r="10" fill={color} />}
      {verdict === 'bijna' && (
        <>
          <circle cx="12" cy="12" r="9.5" fill="none" stroke={color} strokeWidth="2.5" />
          <path d="M12 2.5 A9.5 9.5 0 0 0 12 21.5 Z" fill={color} />
        </>
      )}
      {(verdict === 'nog-eens' || verdict === 'niet-gehoord') && (
        <circle
          cx="12"
          cy="12"
          r="9.5"
          fill="none"
          stroke={color}
          strokeWidth="2.5"
          strokeDasharray={verdict === 'niet-gehoord' ? '3 3' : undefined}
        />
      )}
    </svg>
  );
}

export const VERDICT_WORD: Record<Verdict, string> = {
  raak: 'Raak',
  bijna: 'Bijna',
  'nog-eens': 'Nog eens',
  'niet-gehoord': 'Niet gehoord',
};

/** Renders coach text with *emphasis*. */
export function CoachText({ text, className = '' }: { text: string; className?: string }) {
  const parts = text.split(/(\*[^*]+\*)/g);
  return (
    <p className={className}>
      {parts.map((p, i) =>
        p.startsWith('*') && p.endsWith('*') ? (
          <em key={i} className="coach-em">
            {p.slice(1, -1)}
          </em>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </p>
  );
}

export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-ui border border-dashed border-line p-6">
      <h2 className="text-lg font-bold">{title}</h2>
      {children && <div className="text-ink-2">{children}</div>}
      {action}
    </div>
  );
}

/** Support level as dots: one per non-zero step, filled up to the current level. */
export function SupportDots({ steps, value }: { steps: number[]; value: number }) {
  const levels = steps.filter((s) => s > 0);
  return (
    <span className="inline-flex items-center gap-1" aria-hidden>
      {levels.map((s, i) => (
        <span
          key={i}
          className="inline-block h-3 w-3 rounded-full border-2"
          style={{
            borderColor: 'var(--accent)',
            background: value > 0 && s <= value + 1e-6 ? 'var(--accent)' : 'transparent',
          }}
        />
      ))}
    </span>
  );
}

export function MicMeter({ level }: { level: number }) {
  const pct = Math.min(100, Math.round(Math.sqrt(level) * 260));
  return (
    <div
      className="h-3 w-full overflow-hidden rounded-full bg-surface-2"
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      aria-label="Microfoonniveau"
    >
      <div
        className="h-full bg-voice transition-[width] duration-75"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}
