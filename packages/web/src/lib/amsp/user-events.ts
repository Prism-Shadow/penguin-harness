/**
 * The shell shares the Session list's user stream and machines aggregate. A full-page
 * app outside the shell shares its own server's stream instead. Other surfaces listen
 * here rather than opening another connection.
 */
import type { ServerEvent } from "@prismshadow/penguin-server/api";

type Listener = (ev: ServerEvent) => void;

const listeners = new Map<Listener, (() => void) | undefined>();

/** Machine readers can also invalidate a snapshot when the stream could not replay. */
export function subscribeUserEvents(fn: Listener, onMachineGap?: () => void): () => void {
  listeners.set(fn, onMachineGap);
  return () => {
    listeners.delete(fn);
  };
}

/** Hands one server event to every listener (the provider's call). */
export function publishUserEvent(ev: ServerEvent): void {
  for (const fn of [...listeners.keys()]) fn(ev);
}

/** The aggregate and the full-page stream can both reopen before their first numbered
 * event. Without a cursor the server starts fresh; no replay or resync notice follows. */
export function watchMachineReplay() {
  let opened = false;
  return (lastEventId: string | null) => {
    if (opened && lastEventId === null) publishMachineGap();
    opened = true;
  };
}

/** A gap belongs to the stream, not to any one machine. */
export function publishMachineGap(): void {
  for (const refresh of [...listeners.values()]) refresh?.();
}
