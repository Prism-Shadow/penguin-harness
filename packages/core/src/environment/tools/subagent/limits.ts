/**
 * Default yield duration for background subagent sessions.
 *
 * See `../background/limits.ts` for the clamping logic: only a lower bound is set, and the
 * upper bound is derived from the tool's own `timeoutMs`.
 */

/**
 * Default foreground wait (ms) of `run_subagent`: one minute. A run still going then is left
 * unattended and reports its completion as a `[background_task_done]` message, so a short
 * window costs nothing but keeps the parent free. (`input_subagent` with a prompt never waits;
 * its empty polls use DEFAULT_SUBAGENT_POLL_YIELD_MS.)
 */
export const DEFAULT_SUBAGENT_YIELD_MS = 60_000;
/** Default wait duration (ms) for `input_subagent` empty polling. */
export const DEFAULT_SUBAGENT_POLL_YIELD_MS = 10_000;
