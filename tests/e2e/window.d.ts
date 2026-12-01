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
    /** The kinds of each sequencer play since resetKinds(), oldest first. */
    playedKinds(): string[][];
    resetKinds(): void;
    /** Whether an audio bus is muted, e.g. `third` when the third trio voice is off. */
    busMuted(name: string): boolean;
    /** The volume a bus is set to (the volume panel changes it while it plays). */
    busVolume(name: string): number;
    /** The open practice session: only its state is read here. */
    session: {
      getState(): {
        phase: string;
        progress: { streak: number; support: number } | null;
        result: { tip: { id: string } } | null;
      };
    } | null;
  };
}
