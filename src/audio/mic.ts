/**
 * Microphone input: getUserMedia with all voice processing off (it bends pitch
 * and dynamics), a capture worklet and a pitch worker. Pitch frames arrive in
 * AudioContext milliseconds. A test source (WAV or synthetic signal) can
 * replace the microphone for the dev panel and end-to-end tests: it is started
 * in sync with each recording, through the exact same pipeline.
 */
import captureUrl from './capture.worklet.ts?worker&url';
import { audio } from './engine';
import { isAndroidApp } from '../lib/platform';
import type { PitchFrame } from '../domain/types';

export interface LiveFrame extends PitchFrame {
  rms: number;
}

export interface RecordResult {
  id: string;
  wav: Blob;
  sampleRate: number;
  fromCtxMs: number; // context ms of the first recorded sample
  frames: LiveFrame[];
  peak: number;
}

export interface MicSettingsReport {
  echoCancellation?: boolean;
  noiseSuppression?: boolean;
  autoGainControl?: boolean;
  sampleRate?: number;
  deviceLabel?: string;
}

type FrameListener = (frames: LiveFrame[], level: number) => void;

export type MicError = 'geen-toestemming' | 'geen-microfoon' | 'niet-ondersteund' | 'onbekend';

class MicInput {
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private node: AudioWorkletNode | null = null;
  private sink: GainNode | null = null;
  private worker: Worker | null = null;
  private listeners = new Set<FrameListener>();
  private history: LiveFrame[] = [];
  // Each recording collects its own frames (no shared ring buffer that can roll over).
  private pendingRecords = new Map<
    string,
    { resolve: (r: RecordResult | null) => void; from: number; to: number; frames: LiveFrame[] }
  >();
  private opening: Promise<{ ok: true } | { ok: false; error: MicError }> | null = null;
  private closeTimer: ReturnType<typeof setTimeout> | null = null;
  private moduleLoaded = false;
  private testSignal: { samples: Float32Array; sampleRate: number; offsetMs: number } | null = null;
  private testNodes: AudioBufferSourceNode[] = [];
  level = 0;
  report: MicSettingsReport = {};
  open_ = false;

  get isOpen(): boolean {
    return this.open_;
  }

  get usingTestSource(): boolean {
    return this.testSignal !== null;
  }

  /** Open the microphone (or only the pipeline when a test source is set). Re-entrant. */
  open(): Promise<{ ok: true } | { ok: false; error: MicError }> {
    this.cancelScheduledClose();
    if (this.open_) return Promise.resolve({ ok: true });
    if (!this.opening) {
      this.opening = this.doOpen().finally(() => {
        this.opening = null;
      });
    }
    return this.opening;
  }

  /** Close after a while (leaving a screen); opening again cancels it. Frees the OS mic. */
  scheduleClose(ms = 5000): void {
    this.cancelScheduledClose();
    this.closeTimer = setTimeout(() => {
      this.closeTimer = null;
      // A recording still running: try again a bit later instead of giving up.
      if (this.pendingRecords.size) this.scheduleClose(2000);
      else this.close();
    }, ms);
  }

  private cancelScheduledClose(): void {
    if (this.closeTimer) clearTimeout(this.closeTimer);
    this.closeTimer = null;
  }

  private async doOpen(): Promise<{ ok: true } | { ok: false; error: MicError }> {
    const ctx = audio.ensure();
    try {
      if (!this.moduleLoaded) {
        await ctx.audioWorklet.addModule(captureUrl);
        this.moduleLoaded = true;
      }
    } catch {
      return { ok: false, error: 'niet-ondersteund' };
    }
    if (!this.testSignal) {
      if (!navigator.mediaDevices?.getUserMedia) return { ok: false, error: 'niet-ondersteund' };
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            channelCount: 1,
          },
        });
      } catch (e) {
        const name = (e as DOMException)?.name;
        if (name === 'NotAllowedError' || name === 'SecurityError')
          return { ok: false, error: 'geen-toestemming' };
        if (name === 'NotFoundError' || name === 'OverconstrainedError')
          return { ok: false, error: 'geen-microfoon' };
        return { ok: false, error: 'onbekend' };
      }
      const track = this.stream.getAudioTracks()[0];
      const s = track?.getSettings?.() ?? {};
      this.report = {
        echoCancellation: s.echoCancellation as boolean | undefined,
        noiseSuppression: s.noiseSuppression as boolean | undefined,
        autoGainControl: s.autoGainControl as boolean | undefined,
        sampleRate: s.sampleRate,
        deviceLabel: track?.label,
      };
    }
    this.node = new AudioWorkletNode(ctx, 'demunnik-capture', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCount: 1,
      channelCountMode: 'explicit',
    });
    // Keep the node pulled by the graph, silently: the microphone is never audible.
    this.sink = ctx.createGain();
    this.sink.gain.value = 0;
    this.node.connect(this.sink).connect(ctx.destination);
    if (this.stream) {
      this.source = ctx.createMediaStreamSource(this.stream);
      this.source.connect(this.node);
    }
    this.worker = new Worker(new URL('./pitch.worker.ts', import.meta.url), { type: 'module' });
    const channel = new MessageChannel();
    this.node.port.postMessage({ port: channel.port1 }, [channel.port1]);
    this.worker.postMessage({ type: 'init', port: channel.port2, sampleRate: ctx.sampleRate }, [
      channel.port2,
    ]);
    this.worker.onmessage = (e) => this.onWorker(e.data);
    this.open_ = true;
    return { ok: true };
  }

  /**
   * Close now, unless it is still opening: Android's own permission dialog hides the page
   * while the first open waits for an answer.
   */
  release(): void {
    if (this.open_ && !this.opening) this.close();
  }

  close(): void {
    this.cancelScheduledClose();
    for (const p of this.pendingRecords.values()) p.resolve(null);
    this.pendingRecords.clear();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.source?.disconnect();
    this.node?.disconnect();
    this.sink?.disconnect();
    this.worker?.terminate();
    this.stream = null;
    this.source = null;
    this.node = null;
    this.worker = null;
    this.open_ = false;
    this.history = [];
  }

  /** Use a signal instead of the microphone; it plays in sync with each recording. */
  setTestSignal(samples: Float32Array | null, sampleRate = 48000, offsetMs = 0): void {
    this.testSignal = samples ? { samples, sampleRate, offsetMs } : null;
  }

  private onWorker(d: {
    type: string;
    frames?: LiveFrame[];
    level?: number;
    id?: string;
    wav?: ArrayBuffer;
    sampleRate?: number;
    fromFrame?: number;
    peak?: number;
  }) {
    if (d.type === 'frames' && d.frames) {
      this.level = d.level ?? 0;
      for (const f of d.frames) this.history.push(f);
      if (this.history.length > 6000) this.history.splice(0, this.history.length - 6000);
      for (const r of this.pendingRecords.values())
        for (const f of d.frames) if (f.t >= r.from && f.t <= r.to) r.frames.push(f);
      this.listeners.forEach((l) => l(d.frames!, this.level));
    } else if (d.type === 'level') {
      this.level = d.level ?? 0;
      this.listeners.forEach((l) => l([], this.level));
    } else if (d.type === 'recorded' && d.id) {
      const p = this.pendingRecords.get(d.id);
      if (!p) return;
      this.pendingRecords.delete(d.id);
      const frames = p.frames;
      const ctxRate = audio.ctx?.sampleRate ?? 48000;
      p.resolve({
        id: d.id,
        wav: new Blob([d.wav!], { type: 'audio/wav' }),
        sampleRate: d.sampleRate ?? 22050,
        fromCtxMs: ((d.fromFrame ?? 0) / ctxRate) * 1000,
        frames,
        peak: d.peak ?? 0,
      });
    }
  }

  onFrames(fn: FrameListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Frames in a context-time window (ms). */
  framesBetween(fromMs: number, toMs: number): LiveFrame[] {
    return this.history.filter((f) => f.t >= fromMs && f.t <= toMs);
  }

  /**
   * Record from `fromSec` to `toSec` (context time). With a test source the
   * signal starts at `testStartSec` (the moment the singer should start).
   */
  record(
    fromSec: number,
    toSec: number,
    testStartSec?: number,
  ): { id: string; done: Promise<RecordResult | null> } {
    const ctx = audio.ensure();
    const id = `rec_${Math.round(fromSec * 1000)}_${Math.random().toString(36).slice(2, 7)}`;
    const sr = ctx.sampleRate;
    // Resolves with null when cancelled, stopped early or when the microphone is not open.
    if (!this.worker) return { id, done: Promise.resolve(null) };
    const done = new Promise<RecordResult | null>((resolve) => {
      this.pendingRecords.set(id, { resolve, from: fromSec * 1000, to: toSec * 1000, frames: [] });
    });
    this.worker?.postMessage({
      type: 'record',
      id,
      from: Math.floor(fromSec * sr),
      to: Math.ceil(toSec * sr),
    });
    if (this.testSignal && this.node) {
      const { samples, sampleRate, offsetMs } = this.testSignal;
      const buf = ctx.createBuffer(1, samples.length, sampleRate);
      buf.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(this.node);
      src.start(Math.max(ctx.currentTime, (testStartSec ?? fromSec) + offsetMs / 1000));
      this.testNodes.push(src);
      src.onended = () => {
        src.disconnect();
        this.testNodes = this.testNodes.filter((n) => n !== src);
      };
    }
    return { id, done };
  }

  /** Stop a recording now and return the frames it collected so far ("Klaar" while singing in). */
  stopEarly(id: string): LiveFrame[] {
    const frames = this.pendingRecords.get(id)?.frames ?? [];
    this.cancel(id);
    return frames;
  }

  cancel(id: string): void {
    this.worker?.postMessage({ type: 'cancel', id });
    this.pendingRecords.get(id)?.resolve(null);
    this.pendingRecords.delete(id);
    for (const n of this.testNodes) {
      try {
        n.stop();
      } catch {
        /* ignore */
      }
    }
  }
}

export const mic = new MicInput();

// Android app: out of sight (Home, another app, screen off) frees the microphone at once; every
// start opens it again. A tick later, so a running session first pauses itself (session.ts)
// instead of seeing its recording break off. The browser keeps closing it when a screen is left.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden' || !isAndroidApp()) return;
    setTimeout(() => {
      if (document.visibilityState === 'hidden') mic.release();
    }, 0);
  });
}
