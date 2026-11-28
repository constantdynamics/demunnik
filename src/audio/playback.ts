/**
 * Playback of recordings, aligned with resynthesised melody and target
 * (terugluisteren, "Luister je groei"). A trio take (D35) can also be heard with
 * the other two voices: the melody (unless you sang it) and `others` on the
 * third bus.
 */
import type { SoundEvent } from '../domain/arrange';
import type { OtherVoice, TimedNote, TrioPart } from '../domain/types';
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

/** 'trio' (D35): you with the other two trio voices. */
export type Mix = 'duet' | 'jij' | 'doel' | 'trio';

/** The trio voices of a take: the part you sang and the stems the app sang besides the melody. */
export interface TakeTrioVoices {
  part: TrioPart;
  others: OtherVoice[];
}

function voiceEvents(notes: TimedNote[], kind: 'melody' | 'support' | 'third', fromMs: number) {
  return notes
    .filter((n) => n.endMs > fromMs)
    .map((n): SoundEvent => ({
      t: n.startMs / 1000,
      dur: (n.endMs - n.startMs) / 1000,
      kind,
      midi: n.pitch,
      gain: 0.8,
    }));
}

export class TakePlayer {
  private seq = new Sequencer();
  private src: AudioBufferSourceNode | null = null;
  private gain: GainNode | null = null;
  t0 = 0; // context time of unit time 0
  playing = false;
  private endTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Play one take. Resolves when finished or stopped. `trio` is given for trio
   * takes; the 'trio' mix plays the melody (unless it was your part) and the
   * other stems on the third bus, which practice may have left muted.
   */
  play(
    buffer: AudioBuffer,
    audioStartMs: number,
    melody: TimedNote[],
    target: TimedNote[],
    mix: Mix,
    a4: number,
    fromMs = 0,
    trio?: TakeTrioVoices,
  ): Promise<void> {
    this.stop();
    const ctx = audio.ensure();
    const buses = audio.buses!;
    this.t0 = ctx.currentTime + 0.25 - fromMs / 1000;
    const events: SoundEvent[] = [];
    if (mix === 'duet' || (mix === 'trio' && trio?.part !== 'melodie'))
      events.push(...voiceEvents(melody, 'melody', fromMs));
    if (mix === 'doel') events.push(...voiceEvents(target, 'support', fromMs));
    if (mix === 'trio' && trio) {
      for (const o of trio.others) events.push(...voiceEvents(o.notes, 'third', fromMs));
      audio.setMuted('third', false);
    }
    events.sort((a, b) => a.t - b.t);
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
    const endMs = Math.max(
      buffer.duration * 1000 + audioStartMs,
      ...melody.map((n) => n.endMs),
      ...(trio?.others ?? []).flatMap((o) => o.notes.map((n) => n.endMs)),
    );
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
