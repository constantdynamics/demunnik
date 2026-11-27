/**
 * Generates the WAV for the real Chromium fake-microphone test: a steady,
 * voice-like D4 (the fifth above a G3 drone for a tenor), looping seamlessly.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { synthNotes } from '../../src/pitch/signals';
import { encodeWav } from '../../src/pitch/wav';

export default function globalSetup() {
  mkdirSync('tests/fixtures', { recursive: true });
  const sr = 48000;
  const ms = 30000;
  const sig = synthNotes([{ pitch: 62, startMs: 0, endMs: ms }], {
    sampleRate: sr,
    wave: 'vowel',
    vibratoHz: 5,
    vibratoCents: 25,
    amplitude: 0.3,
    attackMs: 1,
    releaseMs: 1,
    durationMs: ms,
  });
  writeFileSync('tests/fixtures/houd-d4.wav', Buffer.from(encodeWav(sig, sr)));
}
