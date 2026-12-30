/** The board in the side panel, and the button of the conversation's toolbar that opens it. */
import { useMemo, useSyncExternalStore } from "react";
import type { MouseEvent } from "react";
import { ProseLinksProvider } from "@prismshadow/penguin-ui";
import type { ProseLinkResolver } from "@prismshadow/penguin-ui";
import { waitingFor } from "@prismshadow/penguin-ui/floe";
import { navigate } from "@prismshadow/penguin-web-plugin";
import type { DockPanelBody, ToolbarPanel } from "@prismshadow/penguin-web-plugin";
import { boardStore } from "./board-store";
import { LiveBoard } from "./live-board";
import { S } from "./strings";

/** There from a conversation's first session on; the number says how many need the user. */
export const useBoardButton: ToolbarPanel = (sessionId) => {
  const store = useMemo(() => boardStore(sessionId), [sessionId]);
  const { workers = [] } = useSyncExternalStore(store.follow, store.get, store.get);
  if (workers.length === 0) return null;
  const waiting = waitingFor(workers);
  return { waiting, ...(waiting > 0 ? { tooltip: S.waiting(waiting) } : {}) };
};

/** As in a reply: a plain click opens the session here, any other as the browser does. */
const openHere: ProseLinkResolver = (href) => ({
  onClick: (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || href === undefined) {
      return;
    }
    event.preventDefault();
    navigate(href);
  },
});

const BoardPanel: DockPanelBody = ({ sessionId }) => {
  const store = useMemo(
    () => (sessionId === undefined ? undefined : boardStore(sessionId)),
    [sessionId],
  );
  if (sessionId === undefined || store === undefined) return null;
  return (
    <ProseLinksProvider resolve={openHere}>
      <LiveBoard sessionId={sessionId} store={store} pane />
    </ProseLinksProvider>
  );
};

/** Opened by its button alone, so the docks do not list it in conversations without a board. */
export const boardPanel = Object.assign(BoardPanel, { offered: () => false });
