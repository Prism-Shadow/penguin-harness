/**
 * The Vite plugin behind the recorded run in the RSI Loop section: an import of
 * `<recording>.json?loop` is that recording without its conversation (`RecordedLoop`), taken out
 * at build time, so the home page knows a run's figures from the start and still loads the
 * conversation only when it is played. A recording made before runs were kept step by step
 * is `null`.
 *
 * Shared by the Vite config and the vitest config, like the blog index's plugin.
 */
import type { RecordedLoop, RunSteps } from "../src/lib/rsi-loop";

const LOOP_IMPORT = /\.json\?loop$/;

/** The JSON the import stands for; Vite's own JSON plugin makes the module of it. */
export function loopOf(recording: string): string {
  const { model, recordedAt, durationMs, steps } = JSON.parse(recording) as Omit<
    RecordedLoop,
    "steps"
  > & { steps?: RunSteps };
  return JSON.stringify(steps ? { model, recordedAt, durationMs, steps } : null);
}

export function recordingLoops(): {
  name: string;
  enforce: "pre";
  transform: (code: string, id: string) => { code: string; map: null } | null;
} {
  return {
    name: "penguin:recording-loops",
    enforce: "pre",
    transform: (code, id) => (LOOP_IMPORT.test(id) ? { code: loopOf(code), map: null } : null),
  };
}
