/**
 * AudioWorklet: copies raw microphone samples, stamped with the context frame
 * they belong to, in chunks of 512 to the pitch worker (via a MessagePort).
 * No processing here: the audio thread must never stall.
 */

declare const currentFrame: number;
declare const sampleRate: number;
declare function registerProcessor(name: string, ctor: unknown): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

const CHUNK = 512;

class CaptureProcessor extends AudioWorkletProcessor {
  private out: MessagePort | null = null;
  private buf = new Float32Array(CHUNK);
  private fill = 0;
  private chunkStart = 0;

  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent) => {
      if (e.data?.port) this.out = e.data.port as MessagePort;
    };
  }

  process(inputs: Float32Array[][]): boolean {
    const ch = inputs[0]?.[0];
    const n = ch ? ch.length : 128;
    for (let i = 0; i < n; i++) {
      if (this.fill === 0) this.chunkStart = currentFrame + i;
      this.buf[this.fill++] = ch ? ch[i] : 0;
      if (this.fill === CHUNK) {
        if (this.out) {
          const copy = this.buf;
          this.out.postMessage({ frame: this.chunkStart, samples: copy, sampleRate }, [
            copy.buffer,
          ]);
          this.buf = new Float32Array(CHUNK);
        }
        this.fill = 0;
      }
    }
    return true;
  }
}

registerProcessor('demunnik-capture', CaptureProcessor);
