/** The board drawn from a store, with what its buttons do: in a reply and in the side panel. */
import { useEffect, useReducer, useSyncExternalStore } from "react";
import { SessionBoard } from "@prismshadow/penguin-ui/floe";
import { formatRelativeShort, toastApiError } from "@prismshadow/penguin-web-plugin";
import { checkWorker, stopWorker } from "./api";
import type { BoardStore } from "./board-store";

const chatOf = (id: string) => `/chat/${encodeURIComponent(id)}`;

/** Re-renders each minute, for "3 min ago". */
function useMinutes(): void {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const timer = setInterval(tick, 60_000);
    return () => clearInterval(timer);
  }, []);
}

export function LiveBoard({
  sessionId,
  store,
  title,
  pane = false,
}: {
  sessionId: string;
  store: BoardStore;
  title?: string;
  /** Drawn as the body of the side panel. */
  pane?: boolean;
}) {
  const { workers, stale } = useSyncExternalStore(store.follow, store.get, store.get);
  useMinutes();

  const act = (send: (sessionId: string, id: string) => Promise<void>) => async (id: string) => {
    try {
      await send(sessionId, id);
      await store.read();
    } catch (err) {
      toastApiError(err);
    }
  };
  return (
    <SessionBoard
      {...(title !== undefined ? { title } : {})}
      pane={pane}
      sessions={workers}
      stale={stale}
      onRetry={() => void store.read()}
      href={chatOf}
      ago={formatRelativeShort}
      onStop={act(stopWorker)}
      onCheck={act(checkWorker)}
    />
  );
}
