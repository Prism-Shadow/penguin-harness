/**
 * Asks a server what stopping it would cut off, for the question before a quit (quit-question.ts).
 * No Electron imports, so it unit-tests under plain vitest.
 */
import { workInProgress } from "./quit-question.js";
import type { Work } from "./quit-question.js";

/**
 * What stopping a server would cut off (GET /api/desktop/work): null when nothing is in progress,
 * or when nothing listens there any more, and "unknown" when the server did not say, be it too
 * busy to answer in three seconds or refusing the shell.
 */
export async function serverWork(origin: string, credential: string | null): Promise<Work> {
  if (credential === null) return "unknown";
  try {
    const res = await fetch(`${origin}/api/desktop/work`, {
      headers: { cookie: credential },
      signal: AbortSignal.timeout(3000),
    });
    return res.ok ? workInProgress(await res.json()) : "unknown";
  } catch (err) {
    const { cause } = err as { cause?: { code?: unknown } };
    return cause?.code === "ECONNREFUSED" ? null : "unknown";
  }
}
