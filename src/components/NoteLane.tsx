/**
 * The rolling note lane: melody as calm filled bars, your target as a clear
 * band (± tolerance), your voice as a bright line. Drawn on a canvas in a
 * requestAnimationFrame loop from a ref, so React never re-renders per frame.
 * In a trio the other voices are hollow, dotted bars with a word label, so
 * they differ from the melody by shape and text, not by colour alone.
 */
import { useEffect, useRef } from 'react';
import { displayNote, mod12, type KeyInfo } from '../domain/theory';
import type { FreeClass } from '../domain/scoring';
import type { TimedNote } from '../domain/types';

export interface VoicePoint {
  t: number; // ms in unit time
  midi: number | null;
  cls?: FreeClass;
  inTune?: boolean;
}

export interface LaneModel {
  playheadMs: number; // unit time now (can be negative during count-in)
  melody: TimedNote[];
  target: TimedNote[] | null;
  voice: VoicePoint[];
  toleranceCents: number;
  key: KeyInfo;
  noteNames: 'letters' | 'solmisatie';
  showLyrics: boolean;
  /** Static mode (playback): show the whole unit, no scrolling. */
  staticView?: { fromMs: number; toMs: number };
  countIn?: number | null; // beats left
  freeBands?: number[]; // pitch classes that fit now (free mode)
  marker?: number | null; // highlighted time (playback tap)
  dimTarget?: boolean;
  pitchHint?: [number, number]; // extra pitch range to show (free mode)
  /** extra (D35): the other trio voices; `on` false = switched off (faint, "(uit)"). */
  others?: LaneVoice[];
  /** extra (D35): leave out the filled melody bars (you sing the melody yourself). */
  hideMelody?: boolean;
  /** extra (D35): px kept free of notes above the lyrics (room for the third-voice switch). */
  reserveBottom?: number;
}

export interface LaneVoice {
  notes: TimedNote[];
  label: string; // 'boven', 'midden', 'onder'
  on: boolean;
}

/** A rest longer than this starts a new phrase: the voice's label is repeated there. */
const PHRASE_GAP_MS = 150;

const BEFORE_MS = 2200;
const AFTER_MS = 4800;

function cssVar(el: Element, name: string): string {
  return getComputedStyle(el).getPropertyValue(name).trim() || '#888';
}

export function NoteLane({
  model,
  className = '',
  onTap,
  label,
}: {
  model: React.RefObject<LaneModel | null>;
  className?: string;
  onTap?: (ms: number, midi: number) => void;
  label: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const geom = useRef({ fromMs: 0, pxPerMs: 0.1, lo: 50, hi: 70, h: 100, laneH: 80 });

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    let raf = 0;
    let colors = readColors();
    function readColors() {
      return {
        bg: cssVar(canvas, '--lane-bg'),
        grid: cssVar(canvas, '--lane-grid'),
        text2: cssVar(canvas, '--text-2'),
        text: cssVar(canvas, '--text'),
        melody: cssVar(canvas, '--melody'),
        accent: cssVar(canvas, '--accent'),
        voice: cssVar(canvas, '--voice'),
        good: cssVar(canvas, '--good'),
        near: cssVar(canvas, '--near'),
        miss: cssVar(canvas, '--miss'),
      };
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onScheme = () => (colors = readColors());
    mq.addEventListener?.('change', onScheme);
    const obs = new MutationObserver(onScheme);
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'class'],
    });

    const draw = () => {
      raf = requestAnimationFrame(draw);
      const m = model.current;
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = colors.bg;
      ctx.fillRect(0, 0, w, h);
      if (!m) return;
      const lyricsH = m.showLyrics && m.melody.some((n) => n.lyric) ? 34 : 0;
      const laneH = h - lyricsH;
      const leftPad = 44;
      // Time window.
      let fromMs: number;
      let toMs: number;
      if (m.staticView) {
        fromMs = m.staticView.fromMs;
        toMs = m.staticView.toMs;
      } else {
        const span = w < 500 ? BEFORE_MS + AFTER_MS * 0.75 : BEFORE_MS + AFTER_MS;
        fromMs = m.playheadMs - BEFORE_MS * (w < 500 ? 0.8 : 1);
        toMs = fromMs + span;
      }
      const pxPerMs = (w - leftPad) / (toMs - fromMs);
      const x = (t: number) => leftPad + (t - fromMs) * pxPerMs;
      // Pitch window from the material.
      const pitches = [...m.melody, ...(m.target ?? [])].map((n) => n.pitch);
      for (const o of m.others ?? []) for (const n of o.notes) pitches.push(n.pitch);
      if (m.pitchHint) pitches.push(m.pitchHint[0] + 3, m.pitchHint[1] - 3);
      if (m.staticView) {
        // Playback: make room for where the voice actually went (within reason).
        for (const p of m.voice)
          if (p.midi !== null && pitches.length && Math.abs(p.midi - pitches[0]) < 24)
            pitches.push(p.midi);
      }
      let lo = pitches.length ? Math.min(...pitches) - 3 : 48;
      let hi = pitches.length ? Math.max(...pitches) + 3 : 72;
      if (hi - lo < 14) {
        const c = (hi + lo) / 2;
        lo = Math.floor(c - 7);
        hi = Math.ceil(c + 7);
      }
      // Notes are drawn above the reserved band, so an overlay there never covers one.
      const pitchH = Math.max(40, laneH - (m.reserveBottom ?? 0));
      const semiH = pitchH / (hi - lo);
      const y = (midi: number) => pitchH - (midi - lo) * semiH;
      geom.current = { fromMs, pxPerMs, lo, hi, h, laneH: pitchH };

      // Grid: one line per semitone, stronger on scale tones, labels on the tonic and fifth.
      ctx.font = '600 12px system-ui, sans-serif';
      for (let p = Math.ceil(lo); p <= hi; p++) {
        const inKey = m.key.scale.includes(mod12(p));
        ctx.strokeStyle = colors.grid;
        ctx.lineWidth = inKey ? 1 : 0.5;
        ctx.globalAlpha = inKey ? 1 : 0.5;
        ctx.beginPath();
        ctx.moveTo(leftPad, y(p));
        ctx.lineTo(w, y(p));
        ctx.stroke();
        ctx.globalAlpha = 1;
        if (mod12(p) === m.key.tonic || mod12(p) === m.key.scale[4]) {
          ctx.fillStyle = colors.text2;
          ctx.fillText(
            displayNote(p, m.key, m.noteNames, true),
            4,
            Math.max(14, Math.min(laneH - 4, y(p) + 4)),
          );
        }
      }
      // Free mode: fitting pitch classes as soft bands.
      if (m.freeBands?.length) {
        ctx.fillStyle = colors.good;
        ctx.globalAlpha = 0.08;
        for (let p = Math.ceil(lo); p <= hi; p++) {
          if (m.freeBands.includes(mod12(p)))
            ctx.fillRect(leftPad, y(p) - semiH * 0.45, w - leftPad, semiH * 0.9);
        }
        ctx.globalAlpha = 1;
      }
      const visible = (n: TimedNote) => n.endMs >= fromMs && n.startMs <= toMs;
      // Melody bars.
      ctx.fillStyle = colors.melody;
      for (const n of m.hideMelody ? [] : m.melody) {
        if (!visible(n)) continue;
        const bx = x(n.startMs);
        const bw = Math.max(3, (n.endMs - n.startMs) * pxPerMs - 2);
        roundRect(ctx, bx, y(n.pitch) - semiH * 0.32, bw, semiH * 0.64, Math.min(6, semiH * 0.3));
        ctx.globalAlpha = 0.42;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      // Other trio voices: hollow bars with a dotted outline, a word label below the
      // first note of each phrase; switched off they are faint and labelled "(uit)".
      if (m.others?.length) {
        ctx.font = '600 12px system-ui, sans-serif';
        for (const o of m.others) {
          let prevEnd = -Infinity;
          for (const n of o.notes) {
            const phraseStart = n.startMs - prevEnd > PHRASE_GAP_MS;
            prevEnd = n.endMs;
            if (!visible(n)) continue;
            const bx = x(n.startMs);
            const bw = Math.max(3, (n.endMs - n.startMs) * pxPerMs - 2);
            const top = y(n.pitch) - semiH * 0.32;
            roundRect(ctx, bx, top, bw, semiH * 0.64, Math.min(6, semiH * 0.3));
            ctx.strokeStyle = colors.text2;
            ctx.lineWidth = 1.5;
            ctx.setLineDash([2, 3]);
            ctx.globalAlpha = o.on ? 0.9 : 0.25;
            ctx.stroke();
            ctx.setLineDash([]);
            if (phraseStart) {
              ctx.fillStyle = colors.text2;
              ctx.globalAlpha = o.on ? 1 : 0.7;
              // Below the bar: note names of the target sit above theirs.
              const ly = Math.min(pitchH - 2, top + semiH * 0.64 + 12);
              ctx.fillText(o.on ? o.label : `${o.label} (uit)`, bx + 2, ly);
            }
            ctx.globalAlpha = 1;
          }
        }
      }
      // Target band: ± tolerance, outlined, with a centre line and the note name.
      if (m.target) {
        const band = Math.max(semiH * 0.36, (m.toleranceCents / 100) * semiH);
        for (const n of m.target) {
          if (!visible(n)) continue;
          const bx = x(n.startMs);
          const bw = Math.max(4, (n.endMs - n.startMs) * pxPerMs - 2);
          const cy = y(n.pitch);
          roundRect(ctx, bx, cy - band, bw, band * 2, Math.min(8, band));
          ctx.fillStyle = colors.accent;
          ctx.globalAlpha = m.dimTarget ? 0.08 : 0.2;
          ctx.fill();
          ctx.globalAlpha = m.dimTarget ? 0.45 : 1;
          ctx.strokeStyle = colors.accent;
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(bx + 2, cy);
          ctx.lineTo(bx + bw - 2, cy);
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.globalAlpha = 1;
          if (bw > 26 && semiH > 9) {
            ctx.fillStyle = colors.text;
            ctx.font = `700 ${Math.min(15, Math.max(11, semiH * 0.7))}px system-ui, sans-serif`;
            ctx.fillText(displayNote(n.pitch, m.key, m.noteNames), bx + 5, cy - band - 4);
          }
        }
      }
      // Your voice.
      const pts = m.voice;
      if (pts.length) {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        let prev: VoicePoint | null = null;
        for (const p of pts) {
          if (p.t < fromMs - 50 || p.t > toMs) {
            prev = null;
            continue;
          }
          if (p.midi === null || p.midi < lo - 6 || p.midi > hi + 6) {
            prev = null;
            continue;
          }
          if (
            prev &&
            prev.midi !== null &&
            p.t - prev.t < 60 &&
            Math.abs(p.midi - prev.midi) <= 1.5
          ) {
            ctx.strokeStyle = p.cls ? freeColor(p, colors) : colors.voice;
            // Free mode: in tune is a thick line, not yet in tune a thin one (not colour alone).
            ctx.lineWidth = p.cls && p.cls !== 'schurend' && !p.inTune ? 2.5 : 4;
            ctx.setLineDash(p.cls === 'schurend' ? [6, 5] : []);
            ctx.beginPath();
            ctx.moveTo(x(prev.t), y(prev.midi));
            ctx.lineTo(x(p.t), y(p.midi));
            ctx.stroke();
          }
          prev = p;
        }
        ctx.setLineDash([]);
        const last = [...pts].reverse().find((p) => p.midi !== null);
        if (last && last.midi !== null && !m.staticView && m.playheadMs - last.t < 250) {
          ctx.fillStyle = last.cls ? freeColor(last, colors) : colors.voice;
          ctx.beginPath();
          ctx.arc(x(last.t), y(last.midi), 6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // Playhead / marker.
      const headT = m.marker ?? (m.staticView ? null : m.playheadMs);
      if (headT !== null && headT !== undefined) {
        ctx.strokeStyle = colors.text;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x(headT), 0);
        ctx.lineTo(x(headT), laneH);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      // Lyrics.
      if (lyricsH) {
        ctx.fillStyle = colors.text2;
        ctx.font = '600 15px system-ui, sans-serif';
        let freeFrom = -Infinity;
        for (const n of m.melody) {
          if (!n.lyric || !visible(n)) continue;
          const lx = Math.max(x(n.startMs), freeFrom);
          const wText = ctx.measureText(n.lyric).width;
          if (lx > x(n.startMs) + Math.max(24, (n.endMs - n.startMs) * pxPerMs)) continue; // no room
          ctx.fillText(n.lyric, lx, h - 11);
          freeFrom = lx + wText + 6;
        }
      }
      // Count-in.
      if (m.countIn && m.countIn > 0) {
        ctx.fillStyle = colors.text;
        ctx.globalAlpha = 0.9;
        ctx.font = `800 ${Math.min(120, laneH * 0.4)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(String(m.countIn), w / 2, laneH / 2 + Math.min(40, laneH * 0.13));
        ctx.textAlign = 'start';
        ctx.globalAlpha = 1;
      }
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      mq.removeEventListener?.('change', onScheme);
      obs.disconnect();
    };
  }, [model]);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={label}
      className={`block h-full w-full touch-manipulation ${className}`}
      onPointerUp={(e) => {
        if (!onTap) return;
        const r = (e.target as HTMLCanvasElement).getBoundingClientRect();
        const g = geom.current;
        const px = e.clientX - r.left;
        const py = e.clientY - r.top;
        const ms = g.fromMs + (px - 44) / g.pxPerMs;
        const midi = g.lo + (g.laneH - py) / (g.laneH / (g.hi - g.lo));
        onTap(ms, midi);
      }}
    />
  );
}

function freeColor(p: VoicePoint, c: Record<string, string>): string {
  if (p.cls === 'schurend') return c.miss;
  if (p.cls === 'melodie') return c.melody;
  return p.inTune ? c.good : c.near;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
