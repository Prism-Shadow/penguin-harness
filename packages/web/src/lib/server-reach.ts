/**
 * Whether PenguinHarness itself, the server this page came from, can be reached: what the shell's
 * notice (web-app/server-away-notice.tsx) says for as long as it cannot, and what everything else
 * on the page keeps to itself meanwhile.
 *
 * The API socket is the one connection the page always holds, so its drop, or its silence while
 * an answer is due, is the fact (`apiSocket.awaySince`). A drop shorter than AWAY_GRACE_MS is a blip (a hot update, a laptop
 * changing networks) and says nothing. One place says it: a request that failed only because the
 * server is away raises no toast of its own (`unlessServerAway`); a write that failed so is said
 * once the server is back.
 */
import { useSyncExternalStore } from "react";
import { ApiError } from "../api/client";
import { apiSocket } from "../api/socket";

/** How long the server may be out of reach before the page says so. */
export const AWAY_GRACE_MS = 2_000;
/** After this long, the notice also says what the person can do. */
export const AWAY_LONG_MS = 30_000;

export type ServerReach = "here" | "away" | "longAway";

let reach: ServerReach = "here";
let timer: ReturnType<typeof setTimeout> | null = null;
let stop: (() => void) | null = null;
const listeners = new Set<() => void>();

/** What the drop amounts to by now, and when to look again. */
function settle(): void {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  const since = apiSocket.awaySince();
  const gone = since === null ? 0 : performance.now() - since;
  const next: ServerReach =
    since === null || gone < AWAY_GRACE_MS ? "here" : gone < AWAY_LONG_MS ? "away" : "longAway";
  if (since !== null && next !== "longAway")
    timer = setTimeout(settle, (next === "here" ? AWAY_GRACE_MS : AWAY_LONG_MS) - gone);
  if (next === reach && since !== null) return;
  reach = next;
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (stop === null) {
    stop = apiSocket.onAway(settle);
    settle();
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    stop?.();
    stop = null;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    reach = "here";
  };
}

/** Whether the server can be reached, as the page says it. */
export function useServerReach(): ServerReach {
  return useSyncExternalStore(
    subscribe,
    () => reach,
    () => "here" as const,
  );
}

/** Asks for the server now instead of at the next attempt. */
export function retryServer(): void {
  apiSocket.retryNow();
}

/**
 * Runs `say`, which reports `err`, unless the notice already says why: the request found no
 * server. While a drop is too young to be called one, `say` waits for what it turns out to be:
 * a blip is reported as the failure it was for this request, an outage by the notice alone. The
 * notice does not say that something was not saved, and it goes: a write's `say` waits for the
 * server's return.
 */
export function unlessServerAway(err: unknown, say: () => void): void {
  const unreached = err instanceof ApiError && err.status === 0 && err.code === "network_error";
  if (!unreached || stop === null || apiSocket.awaySince() === null) return say();
  const write = err.unansweredWrite;
  if (reach !== "here" && !write) return;
  const off = subscribe(() => {
    const back = apiSocket.awaySince() === null;
    if (!back && (write || reach === "here")) return;
    off();
    if (back) say();
  });
}
