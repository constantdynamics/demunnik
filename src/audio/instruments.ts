/**
 * Synthesised instruments. Melody and support voice are warm, voice-like
 * sounds (two detuned sawtooths through vowel formants with delayed vibrato),
 * each with a different vowel so you can tell them apart. Piano-ish chords,
 * a soft bass, a click and a bell-like start-note cue.
 */
import { midiToHz } from '../domain/theory';

export type Vowel = 'aa' | 'oo' | 'ee';

const FORMANTS: Record<Vowel, [number, number, number][]> = {
  // [frequency, Q, gain]
  aa: [
    [730, 6, 1],
    [1090, 8, 0.45],
    [2440, 10, 0.18],
  ],
  oo: [
    [400, 5, 1],
    [800, 7, 0.35],
    [2300, 10, 0.08],
  ],
  ee: [
    [530, 6, 1],
    [1840, 9, 0.35],
    [2480, 10, 0.15],
  ],
};

export interface Voice {
  stop(at?: number): void;
}

const active = new Set<{ stop: (at?: number) => void }>();

export function stopAllVoices(ctx: BaseAudioContext): void {
  for (const v of active) v.stop(ctx.currentTime);
  active.clear();
}

function track(v: { stop: (at?: number) => void }, endAt: number, ctx: BaseAudioContext): Voice {
  active.add(v);
  const ms = Math.max(0, (endAt - ctx.currentTime) * 1000 + 300);
  setTimeout(() => active.delete(v), ms);
  return v;
}

export interface VoiceOptions {
  vowel?: Vowel;
  gain?: number;
  a4?: number;
  vibrato?: boolean;
}

/** A sung-sounding note on `dest`. */
export function playVoice(
  ctx: BaseAudioContext,
  dest: AudioNode,
  midi: number,
  t0: number,
  dur: number,
  o: VoiceOptions = {},
): Voice {
  const a4 = o.a4 ?? 440;
  const f = midiToHz(midi, a4);
  const gain = o.gain ?? 0.5;
  const out = ctx.createGain();
  out.gain.value = 0;
  const pre = ctx.createGain();
  pre.gain.value = 0.18;
  const oscs: OscillatorNode[] = [];
  for (const detune of [-5, 5]) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = f;
    osc.detune.value = detune;
    osc.connect(pre);
    oscs.push(osc);
  }
  // A sine fundamental keeps low notes round.
  const fund = ctx.createOscillator();
  fund.type = 'sine';
  fund.frequency.value = f;
  const fundGain = ctx.createGain();
  fundGain.gain.value = 0.55;
  fund.connect(fundGain).connect(out);
  oscs.push(fund);
  // Formant filters in parallel.
  for (const [freq, q, g] of FORMANTS[o.vowel ?? 'aa']) {
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = q;
    const bg = ctx.createGain();
    bg.gain.value = g * 2.2;
    pre.connect(bp).connect(bg).connect(out);
  }
  // Delayed vibrato (5 Hz, ±12 cents).
  if (o.vibrato !== false && dur > 0.45) {
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 5;
    const depth = ctx.createGain();
    depth.gain.setValueAtTime(0, t0);
    depth.gain.linearRampToValueAtTime(0, t0 + 0.3);
    depth.gain.linearRampToValueAtTime(12, t0 + 0.7);
    lfo.connect(depth);
    for (const osc of oscs) depth.connect(osc.detune);
    oscs.push(lfo);
  }
  const attack = Math.min(0.06, dur / 3);
  const release = 0.12;
  const end = t0 + Math.max(dur, attack + 0.02);
  out.gain.setValueAtTime(0, t0);
  out.gain.linearRampToValueAtTime(gain, t0 + attack);
  out.gain.setValueAtTime(gain, end - 0.02);
  out.gain.linearRampToValueAtTime(gain * 0.85, end);
  out.gain.setTargetAtTime(0, end, release / 3);
  out.connect(dest);
  for (const osc of oscs) {
    osc.start(t0);
    osc.stop(end + release * 2);
  }
  let stopped = false;
  return track(
    {
      stop(at?: number) {
        if (stopped) return;
        stopped = true;
        const t = Math.max(at ?? ctx.currentTime, ctx.currentTime);
        out.gain.cancelScheduledValues(t);
        out.gain.setTargetAtTime(0, t, 0.02);
        for (const osc of oscs) {
          try {
            osc.stop(t + 0.1);
          } catch {
            /* already stopped */
          }
        }
      },
    },
    end + release * 2,
    ctx,
  );
}

function simpleTone(
  ctx: BaseAudioContext,
  dest: AudioNode,
  partials: { mult: number; gain: number; type?: OscillatorType }[],
  f: number,
  t0: number,
  dur: number,
  peak: number,
  decay: number,
  lowpass?: number,
): Voice {
  const out = ctx.createGain();
  out.gain.value = 0;
  let node: AudioNode = out;
  if (lowpass) {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = lowpass;
    out.connect(lp);
    node = lp;
  }
  node.connect(dest);
  const oscs = partials.map((p) => {
    const o = ctx.createOscillator();
    o.type = p.type ?? 'sine';
    o.frequency.value = f * p.mult;
    const g = ctx.createGain();
    g.gain.value = p.gain;
    o.connect(g).connect(out);
    return o;
  });
  const end = t0 + dur;
  out.gain.setValueAtTime(0, t0);
  out.gain.linearRampToValueAtTime(peak, t0 + 0.008);
  out.gain.setTargetAtTime(peak * 0.25, t0 + 0.01, decay);
  out.gain.setTargetAtTime(0, end, 0.08);
  for (const o of oscs) {
    o.start(t0);
    o.stop(end + 0.5);
  }
  let stopped = false;
  return track(
    {
      stop(at?: number) {
        if (stopped) return;
        stopped = true;
        const t = Math.max(at ?? ctx.currentTime, ctx.currentTime);
        out.gain.cancelScheduledValues(t);
        out.gain.setTargetAtTime(0, t, 0.02);
        for (const o of oscs) {
          try {
            o.stop(t + 0.1);
          } catch {
            /* ignore */
          }
        }
      },
    },
    end + 0.5,
    ctx,
  );
}

export function playPiano(
  ctx: BaseAudioContext,
  dest: AudioNode,
  midi: number,
  t0: number,
  dur: number,
  gain = 0.25,
  a4 = 440,
): Voice {
  return simpleTone(
    ctx,
    dest,
    [
      { mult: 1, gain: 1 },
      { mult: 2, gain: 0.35 },
      { mult: 3, gain: 0.12 },
      { mult: 4.01, gain: 0.05 },
    ],
    midiToHz(midi, a4),
    t0,
    dur,
    gain,
    0.35,
    3200,
  );
}

export function playPluck(
  ctx: BaseAudioContext,
  dest: AudioNode,
  midi: number,
  t0: number,
  dur: number,
  gain = 0.25,
  a4 = 440,
): Voice {
  return simpleTone(
    ctx,
    dest,
    [
      { mult: 1, gain: 1, type: 'triangle' },
      { mult: 2, gain: 0.25 },
      { mult: 3, gain: 0.1 },
    ],
    midiToHz(midi, a4),
    t0,
    dur,
    gain,
    0.18,
    2600,
  );
}

export function playBass(
  ctx: BaseAudioContext,
  dest: AudioNode,
  midi: number,
  t0: number,
  dur: number,
  gain = 0.35,
  a4 = 440,
): Voice {
  return simpleTone(
    ctx,
    dest,
    [
      { mult: 1, gain: 1, type: 'triangle' },
      { mult: 2, gain: 0.2 },
    ],
    midiToHz(midi, a4),
    t0,
    dur,
    gain,
    0.6,
    900,
  );
}

export function playClick(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t0: number,
  accent = false,
  gain = 0.4,
): Voice {
  return simpleTone(ctx, dest, [{ mult: 1, gain: 1 }], accent ? 1568 : 1046, t0, 0.03, gain, 0.015);
}

/** Soft bell-like start note: like a barbershop pitch pipe. */
export function playCue(
  ctx: BaseAudioContext,
  dest: AudioNode,
  midi: number,
  t0: number,
  dur: number,
  gain = 0.3,
  a4 = 440,
): Voice {
  return simpleTone(
    ctx,
    dest,
    [
      { mult: 1, gain: 1 },
      { mult: 2, gain: 0.15 },
    ],
    midiToHz(midi, a4),
    t0,
    dur,
    gain,
    0.9,
  );
}
