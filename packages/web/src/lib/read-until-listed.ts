/**
 * Reading a list the page cannot do without (the Projects, a Project's Agents) until it is there.
 *
 * A read that fails is made again by itself: soon at first, since most failures are a server that
 * is just starting or swapping, then every 10 s for as long as the list is missing. So a list that
 * could be read again never waits for a press.
 *
 * `failed` is told the cause once the list has been missing for LIST_GRACE_MS: a shorter failure is
 * over before it could be read. A refusal (403) is final and said at once; a sign-in that ended
 * (401, a revoked session) belongs to the sign-in page.
 */
import { ApiError } from "../api/client";
import { apiSocket } from "../api/socket";

/** The waits between the reads, in order; the last one repeats. */
export const LIST_REREAD_MS: readonly number[] = [1_000, 2_000, 4_000, 5_000, 10_000];

/** How long a list may be missing before that is said. */
export const LIST_GRACE_MS = 2_000;

/** The sign-in this page has is over: the sign-in page takes it from here. */
const signedOut = (err: unknown): boolean =>
  err instanceof ApiError &&
  (err.status === 401 ||
    ["identity_changed", "session_revoked", "host_upgrade_required"].includes(err.code));

export function readUntilListed({
  read,
  missing,
  reading,
  failed,
}: {
  /** Reads the list; rejects when it could not. */
  read: () => Promise<void>;
  /** Whether the list is still missing. */
  missing: () => boolean;
  /** Whether somebody else's read of it is under way. */
  reading: () => boolean;
  /** The list is missing, and this is why. */
  failed: (cause: unknown) => void;
}): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let step = 0;
  const since = performance.now();
  const generation = apiSocket.generation;
  const over = () => stopped || apiSocket.generation !== generation || !missing();
  const later = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => void load(), ms);
  };
  const load = async (first = false) => {
    timer = undefined;
    if (over()) return;
    if (!first && reading()) return later(1_000);
    try {
      await read();
    } catch (err) {
      if (over() || signedOut(err)) return;
      const refused = err instanceof ApiError && err.status === 403;
      if (refused || performance.now() - since >= LIST_GRACE_MS) failed(err);
      if (refused) return;
    }
    if (over()) return;
    later(LIST_REREAD_MS[Math.min(step++, LIST_REREAD_MS.length - 1)]!);
  };
  void load(true);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
