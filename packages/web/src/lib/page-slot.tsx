import {
  Activity,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { PageOverlays, PageOverlaysProvider } from "@prismshadow/penguin-kit";
import { layer } from "@prismshadow/penguin-ui";
import {
  useDockBounds,
  usePanelPlace,
  sessionAppPair,
  slotDomId,
  contextualDockPage,
} from "./session-app-dock";
import { PaneFocus, PageArrival, PageIdentity } from "./page-focus";
import { usePageWorkspace } from "./page-workspace-context";
import { windowBridge } from "./window-bridge";

const narrowQuery = "(max-width: 767px)";
function listen(resize: () => void) {
  const media = window.matchMedia(narrowQuery);
  media.addEventListener("change", resize);
  return () => media.removeEventListener("change", resize);
}
export function useNarrow() {
  return useSyncExternalStore(
    listen,
    () => window.matchMedia(narrowQuery).matches,
    () => false,
  );
}

/**
 * What a box on the window's top row takes to drag the window, every control on it left out (the
 * kit's `data-window-drag`). Nothing in a browser.
 */
export const windowDrag = () => (windowBridge() === null ? {} : { "data-window-drag": "" });

/** Positioned siblings keep their React and iframe instances when they change sides. */
export function PageSlot({
  id,
  keepRunning = false,
  children,
}: {
  id: string;
  keepRunning?: boolean;
  children: ReactNode;
}) {
  const workspace = usePageWorkspace();
  const bounds = useDockBounds(id);
  const place = usePanelPlace(id);
  // What the page opens over the window hangs outside this box, in a layer that goes with the page.
  const [overlays] = useState(() => new PageOverlays());
  useLayoutEffect(() => () => overlays.end(), [overlays]);
  if (!workspace) return children;
  const { layout, current } = workspace;
  const page = layout.pages.find((item) => item.id === id);
  const side = layout.visible.indexOf(id);
  const fullScreen = !!workspace.exitFullScreen;
  const pair = fullScreen ? null : sessionAppPair(layout);
  // Each panel's page is drawn: the one paired with the conversation (the address names it), and
  // the one standing in its other panel.
  const docked = pair?.app.id === id || place !== null;
  const shown =
    !!current &&
    (fullScreen
      ? id === current.id
      : docked
        ? !!bounds &&
          bounds.width > 0 &&
          bounds.height > 0 &&
          !!page &&
          !contextualDockPage(page.path)
        : side >= 0 && (!!pair || id === layout.focus));
  const focused = shown && layout.focus === id;
  const style: CSSProperties =
    docked && bounds
      ? {
          left: bounds.left,
          top: bounds.top,
          right: "auto",
          bottom: "auto",
          width: bounds.width,
          height: bounds.height,
          zIndex: layer("raised"),
        }
      : {};
  const activate = () => {
    if (page && shown && !focused) workspace.focus(page);
  };
  return (
    <div
      id={slotDomId(id)}
      data-workspace-page={id}
      data-pane={shown ? (docked ? "right" : pair ? "left" : "full") : undefined}
      className={`absolute inset-0 min-w-0 ${shown ? "" : "invisible"}`}
      inert={!shown}
      style={style}
      onPointerDownCapture={activate}
      onFocusCapture={activate}
    >
      <PageIdentity.Provider value={page}>
        <PaneFocus.Provider value={focused}>
          <ComingAndGoing overlays={overlays} shown={shown} keepRunning={keepRunning}>
            {children}
          </ComingAndGoing>
        </PaneFocus.Provider>
      </PageIdentity.Provider>
    </div>
  );
}

/** Draws the page while it is shown, counts its returns, and has its overlays go with it. */
function ComingAndGoing({
  overlays,
  shown,
  keepRunning,
  children,
}: {
  overlays: PageOverlays;
  shown: boolean;
  keepRunning: boolean;
  children: ReactNode;
}) {
  const [wasShown, setWasShown] = useState(shown);
  const [arrival, setArrival] = useState(0);
  // A page with something open over it stays drawn until that has closed: hidden first, the menu or
  // the group of apps would not hear that its page is left, and stand in the window's corner after.
  const [closing, setClosing] = useState(false);
  if (wasShown !== shown) {
    setWasShown(shown);
    setClosing(!shown && !overlays.isEmpty);
    if (shown) setArrival((n) => n + 1);
  }
  return (
    <PageArrival.Provider value={arrival}>
      <PageOverlaysProvider value={overlays}>
        {keepRunning ? (
          children
        ) : (
          <Activity mode={shown || closing ? "visible" : "hidden"}>{children}</Activity>
        )}
      </PageOverlaysProvider>
      <OverlaysPlace overlays={overlays} shown={shown} onMoved={() => setClosing(false)} />
    </PageArrival.Provider>
  );
}

/** Has the page's overlays go and come back in the frame in which the page does. */
function OverlaysPlace({
  overlays,
  shown,
  onMoved,
}: {
  overlays: PageOverlays;
  shown: boolean;
  onMoved: () => void;
}) {
  const isNew = useRef(true);
  useLayoutEffect(() => {
    // Nobody left a page that has not been on screen yet, so nothing of the window closes.
    const closing = isNew.current ? [] : PageOverlays.ofWindow();
    isNew.current = false;
    const move = () => {
      overlays.move(shown ? "here" : "away", closing);
      onMoved();
    };
    // After the commit and before the frame: a dialog lets go of the keyboard and the scroll in it.
    queueMicrotask(() => (overlays.isEmpty ? move() : flushSync(move)));
  }, [overlays, shown]);
  return null;
}
