/**
 * Playback of recordings, aligned with resynthesised melody and target
 * (terugluisteren, "Luister je groei").
 */
import type { SoundEvent } from '../domain/arrange';
import type { TimedNote } from '../domain/types';
import { audio } from './engine';
import { Sequencer } from './sequencer';

const decoded = new Map<string, AudioBuffer>();

export async function decodeBlob(key: string, blob: Blob): Promise<AudioBuffer> {
  const hit = decoded.get(key);
  if (hit) return hit;
  const ctx = audio.ensure();
  const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
  if (decoded.size > 20) decoded.clear();
  decoded.set(key, buf);
  return buf;
}

export type Mix = 'duet' | 'jij' | 'doel';

export class TakePlayer {
  private seq = new Sequencer();
  private src: AudioBufferSourceNode | null = null;
  private gain: GainNode | null = null;
  t0 = 0; // context time of unit time 0
  playing = false;
  private endTimer: ReturnType<typeof setTimeout> | null = null;

  /** Play one take. Resolves when finished or stopped. */
  play(
    buffer: AudioBuffer,
    audioStartMs: number,
    melody: TimedNote[],
    target: TimedNote[],
    mix: Mix,
    a4: number,
    fromMs = 0,
  ): Promise<void> {
    this.stop();
    const ctx = audio.ensure();
    const buses = audio.buses!;
    this.t0 = ctx.currentTime + 0.25 - fromMs / 1000;
    const events: SoundEvent[] = [];
    if (mix === 'duet')
      for (const n of melody)
        if (n.endMs > fromMs)
          events.push({
            t: n.startMs / 1000,
            dur: (n.endMs - n.startMs) / 1000,
            kind: 'melody',
            midi: n.pitch,
            gain: 0.8,
          });
    if (mix === 'doel')
      for (const n of target)
        if (n.endMs > fromMs)
          events.push({
            t: n.startMs / 1000,
            dur: (n.endMs - n.startMs) / 1000,
            kind: 'support',
            midi: n.pitch,
            gain: 0.8,
          });
    const firstAudible = events.filter((e) => e.t * 1000 >= fromMs - 50);
    this.seq.play(firstAudible, this.t0, { a4 });
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const g = ctx.createGain();
    g.gain.value = 1.6;
    src.connect(g).connect(buses.playback);
    const startAt = this.t0 + audioStartMs / 1000;
    const offset = Math.max(0, ctx.currentTime + 0.25 - startAt);
    src.start(Math.max(ctx.currentTime + 0.02, startAt), offset);
    this.src = src;
    this.gain = g;
    this.playing = true;
    const endMs = Math.max(buffer.duration * 1000 + audioStartMs, ...melody.map((n) => n.endMs));
    return new Promise((resolve) => {
      const left = (this.t0 + endMs / 1000 - ctx.currentTime) * 1000 + 200;
      this.endTimer = setTimeout(() => {
        this.stop();
        resolve();
      }, left);
      src.onended = () => {
        /* the timer resolves; melody may still be sounding */
      };
    });
  }

  positionMs(): number {
    return (audio.now() - this.t0) * 1000;
  }

  stop(): void {
    if (this.endTimer) clearTimeout(this.endTimer);
    this.endTimer = null;
    this.seq.stop();
    try {
      this.src?.stop();
    } catch {
      /* not started */
    }
    this.src?.disconnect();
    this.gain?.disconnect();
    this.src = null;
    this.playing = false;
  }
}
