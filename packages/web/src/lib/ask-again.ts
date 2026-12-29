/**
 * What could not be read is asked for again by itself, at a growing distance, and at once when the
 * server comes back after it was out of reach: nobody has to press Retry for something that works
 * again.
 */
import { useEffect, useRef } from "react";
import { ApiError } from "../api/client";
import { apiSocket } from "../api/socket";
import { AWAY_GRACE_MS, unlessServerAway } from "./server-reach";

/** The waits between the asks for what is on screen as failed; the last one repeats. */
export const ASK_AGAIN_MS: readonly number[] = [5_000, 10_000, 30_000, 60_000];
/** The same for a list no page can do without: mostly, the server is just starting. */
const LIST_REREAD_MS: readonly number[] = [1_000, 2_000, 4_000, 5_000, 10_000, 30_000, 60_000];
const waitOf = (waits: readonly number[], step: number) => waits[Math.min(step, waits.length - 1)]!;

/** Calls `back` whenever the server answers again after it was out of reach; returns the stop. */
export function onServerBack(back: () => void): () => void {
  return apiSocket.onAway(() => {
    if (apiSocket.awaySince() === null) back();
  });
}

/** Whether asking again may bring another answer: the server's trouble may, a refusal stays one. */
export function mayPass(cause: unknown): boolean {
  return cause instanceof ApiError && (cause.status === 0 || cause.status >= 500);
}

/** `failed`: what failed, by a key that is the same for every try; null while nothing has. */
export function useAskAgain(failed: string | null, ask: () => void): void {
  const now = useRef(ask);
  now.current = ask;
  useEffect(() => {
    if (failed === null) return;
    let timer: ReturnType<typeof setTimeout>;
    const later = (step: number) => {
      timer = setTimeout(
        () => {
          now.current();
          later(step + 1);
        },
        waitOf(ASK_AGAIN_MS, step),
      );
    };
    later(0);
    const off = onServerBack(() => now.current());
    return () => {
      clearTimeout(timer);
      off();
    };
  }, [failed]);
}

/** The sign-in this page has is over: the sign-in page takes it from here. */
const signedOut = (err: unknown): boolean =>
  err instanceof ApiError &&
  (err.status === 401 ||
    ["identity_changed", "session_revoked", "host_upgrade_required"].includes(err.code));

/**
 * Reads the Projects or a Project's Agents until they are there. `failed` hears the cause once the
 * list has been missing for AWAY_GRACE_MS, a refusal at once; while the shell says that the server
 * is away, nothing more is said.
 */
export function readUntilListed({
  read,
  missing,
  reading,
  failed,
}: {
  read: () => Promise<void>;
  missing: () => boolean;
  /** Whether somebody else's read of it is under way. */
  reading: () => boolean;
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
      if (refused || performance.now() - since >= AWAY_GRACE_MS)
        unlessServerAway(err, () => {
          if (!over()) failed(err);
        });
      if (refused) return;
    }
    if (!over()) later(waitOf(LIST_REREAD_MS, step++));
  };
  void load(true);
  const off = onServerBack(() => {
    if (timer === undefined || over()) return;
    step = 0;
    later(0);
  });
  return () => {
    stopped = true;
    clearTimeout(timer);
    off();
  };
}
