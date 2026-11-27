/**
 * One AudioContext for the whole app, created or resumed inside a user gesture
 * (browsers block sound otherwise). Playback buses with their own volume, a
 * safe master limiter (no harsh peaks in headphones). The microphone never
 * goes to the output.
 */

export type BusName = 'melody' | 'support' | 'accomp' | 'click' | 'cue' | 'playback';

export interface Buses {
  melody: GainNode;
  support: GainNode;
  accomp: GainNode;
  click: GainNode;
  cue: GainNode;
  playback: GainNode;
  master: GainNode;
}

const PAN: Partial<Record<BusName, number>> = { melody: -0.22, support: 0.22 };
const MASTER_CEILING = 0.9;

class AudioEngine {
  ctx: AudioContext | null = null;
  buses: Buses | null = null;
  private listeners = new Set<(state: string) => void>();
  private volumes: Record<BusName | 'master', number> = {
    melody: 0.8,
    support: 0.8,
    accomp: 0.5,
    click: 0.5,
    cue: 0.6,
    playback: 1,
    master: 0.85,
  };

  get supported(): boolean {
    return (
      typeof window !== 'undefined' && ('AudioContext' in window || 'webkitAudioContext' in window)
    );
  }

  ensure(): AudioContext {
    if (this.ctx) return this.ctx;
    const Ctor: typeof AudioContext =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctor({ latencyHint: 'interactive' });
    this.ctx = ctx;
    const master = ctx.createGain();
    master.gain.value = this.volumes.master;
    // Limiter: fast compressor with a high ratio just below full scale.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 4;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.15;
    const ceiling = ctx.createGain();
    ceiling.gain.value = MASTER_CEILING;
    master.connect(limiter).connect(ceiling).connect(ctx.destination);
    const make = (name: BusName): GainNode => {
      const g = ctx.createGain();
      g.gain.value = this.volumes[name];
      const pan = PAN[name];
      if (pan !== undefined && 'createStereoPanner' in ctx) {
        const p = ctx.createStereoPanner();
        p.pan.value = pan;
        g.connect(p).connect(master);
      } else g.connect(master);
      return g;
    };
    this.buses = {
      melody: make('melody'),
      support: make('support'),
      accomp: make('accomp'),
      click: make('click'),
      cue: make('cue'),
      playback: make('playback'),
      master,
    };
    ctx.onstatechange = () => this.listeners.forEach((l) => l(ctx.state));
    return ctx;
  }

  /** Call from a tap/click handler. Safe to call repeatedly. */
  async unlock(): Promise<boolean> {
    if (!this.supported) return false;
    // iOS 17+: keep playback and microphone on the same route.
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    try {
      if (nav.audioSession) nav.audioSession.type = 'play-and-record';
    } catch {
      /* not supported */
    }
    const ctx = this.ensure();
    if (ctx.state !== 'running') {
      try {
        await ctx.resume();
      } catch {
        /* resume can fail outside a gesture */
      }
    }
    // A silent buffer starts the output on iOS.
    try {
      const b = ctx.createBuffer(1, 1, ctx.sampleRate);
      const s = ctx.createBufferSource();
      s.buffer = b;
      s.connect(ctx.destination);
      s.start();
    } catch {
      /* ignore */
    }
    return ctx.state === 'running';
  }

  get running(): boolean {
    return this.ctx?.state === 'running';
  }

  now(): number {
    return this.ctx?.currentTime ?? 0;
  }

  /** Output latency in seconds as reported by the browser (0 when unknown). */
  outputLatency(): number {
    const ctx = this.ctx as (AudioContext & { outputLatency?: number }) | null;
    if (!ctx) return 0;
    return (ctx.outputLatency ?? 0) + (ctx.baseLatency ?? 0);
  }

  setVolume(name: BusName | 'master', v: number): void {
    this.volumes[name] = v;
    const bus = this.buses?.[name];
    if (bus && this.ctx) bus.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03);
  }

  volume(name: BusName | 'master'): number {
    return this.volumes[name];
  }

  onState(fn: (state: string) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

export const audio = new AudioEngine();
