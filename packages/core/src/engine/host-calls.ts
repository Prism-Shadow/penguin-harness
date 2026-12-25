/**
 * Calling back into the host — the approval callback and the hook consults — on the engine's
 * terms: a callback that throws decides nothing, and one still pending when the user stops the
 * Task is not waited for.
 */
import { messageOf } from "./payloads.js";

/**
 * A host callback's answer, or null when it has none to give: it threw (reported on stderr as
 * "`label` threw", with what the engine does instead, e.g. "ignoring"), or `signal` fired — a
 * stop must end the Task even if the host never settles the callback, so nothing is called
 * once it has fired and a pending answer is dropped when it does. A rejection that arrives
 * after the stop is swallowed rather than left unhandled.
 */
export async function askHost<T>(
  label: string,
  instead: string,
  call: () => T | Promise<T>,
  signal?: AbortSignal,
): Promise<T | null> {
  if (signal?.aborted) return null;
  let onAbort: (() => void) | undefined;
  try {
    const answer = Promise.resolve(call());
    if (!signal) return await answer;
    const stopped = new Promise<null>((resolve) => {
      onAbort = () => resolve(null);
      signal.addEventListener("abort", onAbort, { once: true });
    });
    answer.catch(() => {});
    return await Promise.race([answer, stopped]);
  } catch (err) {
    process.stderr.write(`[penguin] ${label} threw: ${messageOf(err)}; ${instead}.\n`);
    return null;
  } finally {
    if (onAbort) signal?.removeEventListener("abort", onAbort);
  }
}
