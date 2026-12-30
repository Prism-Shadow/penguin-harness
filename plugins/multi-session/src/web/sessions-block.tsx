/** `<Sessions />` in a conversation: the board on its live data, once in full, then as one line. */
import { useCallback, useMemo, useSyncExternalStore } from "react";
import type { FloeSessionsProps } from "@prismshadow/floe";
import { SessionBoardJump } from "@prismshadow/penguin-ui/floe";
import type { LiveBlockProps } from "@prismshadow/penguin-web-plugin";
import { boardStore } from "./board-store";
import { LiveBoard } from "./live-board";

export function SessionsBlock({ sessionId, props }: LiveBlockProps) {
  const { title, ids } = props as FloeSessionsProps;
  const named = ids?.join(" ");
  const store = useMemo(
    () => boardStore(sessionId, named === undefined ? undefined : named.split(" ")),
    [sessionId, named],
  );
  const board = useMemo(() => Symbol("board"), []);
  const join = useCallback((listener: () => void) => store.join(board, listener), [store, board]);
  const { workers, first } = useSyncExternalStore(join, store.get, store.get);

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
      <LiveBoard sessionId={sessionId} store={store} {...(title !== undefined ? { title } : {})} />
    </div>
  );
}
