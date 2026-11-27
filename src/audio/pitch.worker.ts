/**
 * Pitch worker: receives raw sample chunks from the capture worklet, runs the
 * detector every ~10 ms on a sliding window, posts pitch frames (in context
 * milliseconds) to the main thread, and records sample-exact windows to WAV.
 */
import { createDetector, windowFor, type DetectorKind } from '../pitch/detect';
import { PitchTracker } from '../pitch/tracker';
import { encodeWav, resample } from '../pitch/wav';

interface Recording {
  id: string;
  from: number; // context frame
  to: number;
  chunks: Float32Array[];
  filled: number;
}

const REC_RATE = 22050;

let sampleRate = 48000;
let windowSize = 2048;
let hop = 480;
let ring = new Float32Array(4096);
let ringFill = 0; // samples written in total (mod ring)
let lastFrameEnd = 0; // context frame after the latest sample
let sinceDetect = 0;
let detector = createDetector('mpm', windowSize);
let tracker = new PitchTracker();
const recordings: Recording[] = [];
const window_ = new Float32Array(4096);
let pending: { t: number; hz: number | null; clarity: number; rms: number }[] = [];
let level = 0;

function setup(sr: number, kind: DetectorKind) {
  sampleRate = sr;
  windowSize = windowFor(sr);
  hop = Math.round(sr / 100);
  ring = new Float32Array(windowSize * 2);
  ringFill = 0;
  detector = createDetector(kind, windowSize);
  tracker = new PitchTracker();
}

function onChunk(frame: number, samples: Float32Array) {
  // Gap detection: if frames were skipped, reset the tracker.
  if (lastFrameEnd && frame - lastFrameEnd > sampleRate * 0.2) tracker.reset();
  lastFrameEnd = frame + samples.length;
  let sq = 0;
  for (let i = 0; i < samples.length; i++) {
    ring[ringFill % ring.length] = samples[i];
    ringFill++;
    sq += samples[i] * samples[i];
    sinceDetect++;
    if (sinceDetect >= hop && ringFill >= windowSize) {
      sinceDetect = 0;
      const startIdx = ringFill - windowSize;
      for (let k = 0; k < windowSize; k++) window_[k] = ring[(startIdx + k) % ring.length];
      const buf = window_.subarray(0, windowSize);
      const raw = detector.detect(buf, sampleRate);
      // Context frame of the window centre.
      const endFrame = frame + i + 1;
      const centre = endFrame - windowSize / 2;
      const t = (centre / sampleRate) * 1000;
      const f = tracker.push(t, raw);
      pending.push({ t: f.t, hz: f.hz, clarity: f.clarity, rms: raw.rms });
    }
  }
  level = Math.sqrt(sq / samples.length);
  // Frames first, so a finished recording has received all of its frames.
  if (pending.length) {
    (self as unknown as Worker).postMessage({ type: 'frames', frames: pending, level });
    pending = [];
  } else {
    (self as unknown as Worker).postMessage({ type: 'level', level });
  }
  // Recording windows.
  for (const r of recordings) {
    const a = Math.max(frame, r.from);
    const b = Math.min(frame + samples.length, r.to);
    if (b > a) {
      r.chunks.push(samples.slice(a - frame, b - frame));
      r.filled += b - a;
    }
  }
  for (let i = recordings.length - 1; i >= 0; i--) {
    const r = recordings[i];
    if (frame + samples.length >= r.to) {
      recordings.splice(i, 1);
      finish(r);
    }
  }
}

function finish(r: Recording) {
  const total = r.to - r.from;
  const all = new Float32Array(total);
  let o = 0;
  for (const c of r.chunks) {
    all.set(c.subarray(0, Math.min(c.length, total - o)), o);
    o += c.length;
    if (o >= total) break;
  }
  const down = resample(all, sampleRate, REC_RATE);
  const wav = encodeWav(down, REC_RATE);
  let peak = 0;
  for (let i = 0; i < all.length; i++) peak = Math.max(peak, Math.abs(all[i]));
  (self as unknown as Worker).postMessage(
    {
      type: 'recorded',
      id: r.id,
      wav,
      sampleRate: REC_RATE,
      fromFrame: r.from,
      filled: r.filled,
      peak,
    },
    [wav],
  );
}

self.onmessage = (e: MessageEvent) => {
  const d = e.data;
  if (d.type === 'init') {
    setup(d.sampleRate, d.detector ?? 'mpm');
    const port = d.port as MessagePort;
    port.onmessage = (m: MessageEvent) => onChunk(m.data.frame, m.data.samples as Float32Array);
  } else if (d.type === 'record') {
    recordings.push({ id: d.id, from: d.from, to: d.to, chunks: [], filled: 0 });
  } else if (d.type === 'cancel') {
    const i = recordings.findIndex((r) => r.id === d.id);
    if (i >= 0) recordings.splice(i, 1);
  } else if (d.type === 'detector') {
    detector = createDetector(d.detector, windowSize);
    tracker.reset();
  }
};
