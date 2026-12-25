import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  panelHost,
  slotDomId,
  takePages,
  usePageWorkspace,
} from "@prismshadow/penguin-web/internal";
import { isNarrow } from "@prismshadow/penguin-library-session/web";

/** A running app's row, dragged out of the sidebar, opens in a conversation's dock: the place it would take while it is over it. */
export function useAppDockDrop() {
  const workspace = usePageWorkspace()!;
  const [preview, setPreview] = useState<DOMRect | null>(null);
  const shown = useRef<HTMLDivElement>(null);
  /** The dock under the hand: which conversation's, and its place in the window. */
  const dockAt = (id: string, x: number, y: number, under: Element | null) => {
    const app = workspace.pageForDrag(id);
    // Where the docks merge into one bottom surface there is no right dock to preview, and
    // the app would open somewhere the outline never showed.
    if (
      !app ||
      (app.kind !== "window" && app.kind !== "system") ||
      isNarrow() ||
      workspace.exitFullScreen
    )
      return null;
    const slot = under?.closest<HTMLElement>("[data-workspace-page][data-pane]");
    const hovered = workspace.layout.pages.find((item) => item.id === slot?.dataset.workspacePage);
    // Over a page in one of the conversation's panels, the drop is the conversation's too.
    const session =
      hovered?.kind === "session" ? hovered : hovered ? panelHost(workspace.layout) : null;
    if (!session) return null;
    const root = document.getElementById(slotDomId(session.id));
    const row = root?.querySelector<HTMLElement>("[data-dock-row]");
    const area = row?.closest<HTMLElement>("[data-dock-area]");
    const preferred = Number(area?.dataset.rightDockWidth);
    if (!row || !preferred || !workspace.canDockRunningApp(session, app)) return null;
    const rowBox = row.getBoundingClientRect();
    const view = row.closest("[data-page-viewport]")!.getBoundingClientRect();
    const scaleX = row.offsetWidth ? rowBox.width / row.offsetWidth : 1;
    const width = Math.min(preferred * scaleX, view.width);
    const rect = new DOMRect(view.right - width, rowBox.top, width, rowBox.height);
    const within = x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    // The conversation’s physical dock is the only drop target in the page area.
    return within ? { rect, take: () => workspace.dockRunningApp(session, app) } : null;
  };
  const latest = useRef(dockAt);
  latest.current = dockAt;
  useEffect(() => {
    let found: ReturnType<typeof dockAt> = null;
    const show = (rect: DOMRect | null) =>
      // Told many times a second: a new object for an unmoved target would render the page area.
      setPreview((was) =>
        was && rect && JSON.stringify(was) === JSON.stringify(rect) ? was : rect,
      );
    return takePages({
      over(...hand) {
        found = latest.current(...hand);
        show(found?.rect ?? null);
        return found !== null;
      },
      drop: () => found?.take(),
      place: () => shown.current,
      end() {
        found = null;
        show(null);
      },
    });
  }, []);
  return (
    preview &&
    createPortal(
      <div
        ref={shown}
        aria-hidden
        data-testid="session-app-drop-preview"
        className="pointer-events-none fixed z-drag-preview border-2 border-accent bg-accent/10"
        style={{ left: preview.x, top: preview.y, width: preview.width, height: preview.height }}
      />,
      document.body,
    )
  );
}
