/**
 * Re-reads the open conversation's Agent config without re-rendering the chat to ask.
 *
 * The chat used to bump a state counter on every window `focus` so an effect would refetch.
 * Focus is a discrete event, so React rendered the whole chat page — transcript, preview,
 * composer — synchronously inside it, only to start one request (178 ms in one task on a long,
 * streaming session). The refresher is called from the listener instead: the read starts with
 * no render, and the page renders only when it stores what came back — and React skips that
 * render when the values are the ones it already holds.
 *
 * A focus that lands while a read is in flight joins it. A forced refresh (the page just wrote
 * the config) starts a new read, and an answer that a newer read has superseded is dropped, so
 * a read from before the write can never overwrite the value written.
 */

/** One refresher per (Project, Agent); dispose it when either changes or the page unmounts. */
export interface AgentConfigRefresher {
  /** Starts a read. Without `force`, a read already in flight answers for this call too. */
  refresh(force?: boolean): void;
  /** Drops every answer still to come. */
  dispose(): void;
}

export function createAgentConfigRefresher<T>(
  read: () => Promise<T>,
  apply: (value: T) => void,
  /** A read that failed. The values stay as they are; the next focus tries again. */
  failed?: () => void,
): AgentConfigRefresher {
  let disposed = false;
  let latest = 0;
  let inFlight = false;
  return {
    refresh(force = false) {
      if (disposed || (inFlight && !force)) return;
      const mine = ++latest;
      inFlight = true;
      read().then(
        (value) => {
          if (mine !== latest) return;
          inFlight = false;
          if (!disposed) apply(value);
        },
        () => {
          if (mine !== latest) return;
          inFlight = false;
          if (!disposed) failed?.();
        },
      );
    },
    dispose() {
      disposed = true;
    },
  };
}
