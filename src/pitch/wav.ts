/**
 * WAV (PCM 16-bit mono) encoding and decoding, plus simple resampling.
 * Recordings are encoded from the worklet samples, so recording and pitch
 * track are sample-exactly aligned and the file is labelled correctly.
 */

export function resample(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate) return input;
  const ratio = fromRate / toRate;
  const outLen = Math.floor(input.length / ratio);
  const out = new Float32Array(outLen);
  if (ratio > 1) {
    // Downsample with a box filter over the source span (cheap anti-aliasing).
    for (let i = 0; i < outLen; i++) {
      const a = i * ratio;
      const b = a + ratio;
      let s = 0;
      let n = 0;
      for (let j = Math.floor(a); j < Math.min(input.length, Math.ceil(b)); j++) {
        s += input[j];
        n++;
      }
      out[i] = n ? s / n : 0;
    }
  } else {
    for (let i = 0; i < outLen; i++) {
      const x = i * ratio;
      const j = Math.floor(x);
      const f = x - j;
      out[i] = (input[j] ?? 0) * (1 - f) + (input[j + 1] ?? input[j] ?? 0) * f;
    }
  }
  return out;
}

export function encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buffer);
  const w = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  w(0, 'RIFF');
  v.setUint32(4, 36 + samples.length * 2, true);
  w(8, 'WAVE');
  w(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  w(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buffer;
}

export interface DecodedWav {
  sampleRate: number;
  samples: Float32Array; // mono (channels averaged)
}

export function decodeWav(buf: ArrayBuffer): DecodedWav {
  const v = new DataView(buf);
  const tag = (o: number) =>
    String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('Geen WAV-bestand');
  let o = 12;
  let channels = 1;
  let rate = 44100;
  let bits = 16;
  let format = 1;
  while (o + 8 <= v.byteLength) {
    const id = tag(o);
    const size = v.getUint32(o + 4, true);
    if (id === 'fmt ') {
      format = v.getUint16(o + 8, true);
      channels = v.getUint16(o + 10, true);
      rate = v.getUint32(o + 12, true);
      bits = v.getUint16(o + 22, true);
    } else if (id === 'data') {
      const bytes = bits / 8;
      const frames = Math.floor(size / (bytes * channels));
      const out = new Float32Array(frames);
      for (let i = 0; i < frames; i++) {
        let s = 0;
        for (let c = 0; c < channels; c++) {
          const p = o + 8 + (i * channels + c) * bytes;
          if (format === 3 && bits === 32) s += v.getFloat32(p, true);
          else if (bits === 16) s += v.getInt16(p, true) / 0x8000;
          else if (bits === 24) {
            const x = v.getUint8(p) | (v.getUint8(p + 1) << 8) | (v.getInt8(p + 2) << 16);
            s += x / 0x800000;
          } else if (bits === 8) s += (v.getUint8(p) - 128) / 128;
        }
        out[i] = s / channels;
      }
      return { sampleRate: rate, samples: out };
    }
    o += 8 + size + (size % 2);
  }
  throw new Error('WAV zonder data');
}
