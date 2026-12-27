/** `<Sessions />` in a conversation: the board on its live data, once in full, then as one line. */
import { useCallback, useEffect, useMemo, useReducer, useSyncExternalStore } from "react";
import type { FloeSessionsProps } from "@prismshadow/floe";
import { SessionBoard, SessionBoardJump } from "@prismshadow/penguin-ui/floe";
import { formatRelativeShort, toastApiError } from "@prismshadow/penguin-web-plugin";
import type { LiveBlockProps } from "@prismshadow/penguin-web-plugin";
import { checkWorker, stopWorker } from "./api";
import { boardStore } from "./board-store";

const chatOf = (id: string) => `/chat/${encodeURIComponent(id)}`;

/** Re-renders each minute, for "3 min ago". */
function useMinutes(): void {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const timer = setInterval(tick, 60_000);
    return () => clearInterval(timer);
  }, []);
}

export function SessionsBlock({ sessionId, props }: LiveBlockProps) {
  const { title, ids } = props as FloeSessionsProps;
  const named = ids?.join(" ");
  const store = useMemo(
    () => boardStore(sessionId, named === undefined ? undefined : named.split(" ")),
    [sessionId, named],
  );
  const board = useMemo(() => Symbol("board"), []);
  const join = useCallback((listener: () => void) => store.join(board, listener), [store, board]);
  const { workers, stale, first } = useSyncExternalStore(join, store.get, store.get);
  useMinutes();

  const act = (send: (sessionId: string, id: string) => Promise<void>) => async (id: string) => {
    try {
      await send(sessionId, id);
      await store.read();
    } catch (err) {
      toastApiError(err);
    }
  };

  if (first !== undefined && first !== board) {
    return (
      <SessionBoardJump
        sessions={workers}
        onJump={() => {
          const shown = [...document.querySelectorAll("[data-board]")].find(
            (each) => each.getAttribute("data-board") === sessionId,
          );
          shown?.scrollIntoView({ block: "center", behavior: "smooth" });
        }}
      />
    );
  }
  return (
    <div data-board={sessionId}>
      <SessionBoard
        {...(title !== undefined ? { title } : {})}
        sessions={workers}
        stale={stale}
        onRetry={() => void store.read()}
        href={chatOf}
        ago={formatRelativeShort}
        onStop={act(stopWorker)}
        onCheck={act(checkWorker)}
      />
    </div>
  );
}
