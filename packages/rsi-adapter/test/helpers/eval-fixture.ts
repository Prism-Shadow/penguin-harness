/** The fake `codex exec --json` used by the eval cell and eval runner tests. */
import path from "node:path";
import type { EvalBackend } from "../../src/drivers/codex/eval.js";

export const EVAL_FIXTURE = path.resolve(
  import.meta.dirname,
  "..",
  "fixtures",
  "eval",
  "fake-codex.mjs",
);

export function fixtureBackend(mode = "ok", env: NodeJS.ProcessEnv = {}): EvalBackend {
  return {
    kind: "docker",
    command: ({ work }) => ({
      command: process.execPath,
      args: [EVAL_FIXTURE, work],
      env: { ...process.env, MOCK_EVAL_MODE: mode, ...env },
    }),
  };
}
