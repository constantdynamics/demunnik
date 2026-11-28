// The dev API the app exposes with ?dev=1 (src/dev/DevPanel.tsx).
interface Window {
  __demunnik?: {
    setScenario(s: string | null): void;
    micState(): Record<string, unknown>;
    lastFrames(): number;
    testTakes(): Promise<number>;
    pipelineLatency(): Promise<number>;
    calibrationCheck(latencyMs: number): Promise<number>;
    /** Kinds of sound (melody, support, third, …) of the last sequencer play, sorted. */
    lastKinds(): string[];
    resetKinds(): void;
    /** Whether an audio bus is muted, e.g. `third` when the third trio voice is off. */
    busMuted(name: string): boolean;
  };
}
