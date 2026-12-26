import {
  Activity,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type FocusEvent,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import { PageBar, PageOverlays, PageOverlaysProvider, useIsMobile } from "@prismshadow/penguin-kit";
import { layer } from "@prismshadow/penguin-kit/themes";
import {
  DockAppEdge,
  useDockBounds,
  usePanelPlace,
  sessionAppPair,
  slotDomId,
  contextualDockPage,
} from "./session-app-dock";
import { holdWhatIsTyped, usePageLeft } from "./page-asked";
import { PaneFocus, PageArrival, PageIdentity } from "./page-focus";
import { followPage, placeOf, settleOverlays } from "./page-overlays";
import { PageWorkspaceContext, usePageWorkspace } from "./page-workspace-context";
import { leaveInPlace, onceLeft, springMs } from "./swap-fade";
import { TitleRowContext } from "./title-row";
import { windowBridge } from "./window-bridge";

const narrowQuery = "(max-width: 767px)";
let narrowMatchMedia: typeof window.matchMedia | null = null;
let narrowMql: MediaQueryList | null = null;
const narrowListeners = new Set<() => void>();
function onNarrowChange() {
  for (const fn of narrowListeners) fn();
}
function getNarrowMql(): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
  if (narrowMatchMedia !== window.matchMedia) {
    narrowMql?.removeEventListener("change", onNarrowChange);
    narrowMatchMedia = window.matchMedia;
    narrowMql = window.matchMedia(narrowQuery);
    if (narrowListeners.size > 0) narrowMql.addEventListener("change", onNarrowChange);
  }
  return narrowMql;
}
function listen(resize: () => void) {
  const media = getNarrowMql();
  if (!media) return () => {};
  if (narrowListeners.size === 0) media.addEventListener("change", onNarrowChange);
  narrowListeners.add(resize);
  return () => {
    narrowListeners.delete(resize);
    if (narrowListeners.size === 0) narrowMql?.removeEventListener("change", onNarrowChange);
  };
}
export function useNarrow() {
  return useSyncExternalStore(
    listen,
    () => getNarrowMql()?.matches ?? false,
    () => false,
  );
}

/**
 * What changes with the page around it does so at once: page-switch.ts plays that change and marks
 * the page area for it (`data-page-switch`). While it waits (`data-page-wait`) only what was on
 * screen before is seen (`data-stands`), not the page being laid out, which already takes presses.
 *
 * What comes or goes beside a page that stays (an app in the dock, a stand-in replaced) is a
 * fade-through (DESIGN.md §Motion). Both fades start on the same frame: what arrives comes in on
 * effects.default, drawn over what leaves, which is gone within a few frames (effects.through).
 * Reduced motion keeps both (`!` outranks the kit's jump).
 *
 * A view transition, when the router plays one, photographs the change instead (styles.css turns
 * this off meanwhile), so the two never fade the same page twice.
 */
const SLOT_ENTER =
  // ui-allow hand-forced: reduced motion keeps this fade, and the kit's jump would win without `!`
  "transition-opacity starting:opacity-0 duration-(--duration-spring-effects-default) ease-(--ease-spring-effects-default) motion-reduce:duration-(--duration-spring-effects-fast)! motion-reduce:ease-(--ease-spring-effects-fast)! in-data-page-wait:not-data-stands:opacity-0";
// Gone at once, a page is not styled or laid out any more either, however long it is.
const SLOT_LEAVE =
  // ui-allow hand-forced: what leaves is gone within a few frames, also with reduced motion
  "not-data-stands:pointer-events-none in-data-page-switch:not-data-stands:[content-visibility:hidden] transition-opacity opacity-0 duration-(--duration-spring-effects-through)! ease-(--ease-spring-effects-through) data-stands:opacity-100";
// ui-allow hand-forced: page-switch.ts plays the change itself; a second fade would show the page twice
const SLOT_AT_ONCE = "in-data-page-switch:transition-none!";

const refuse = (event: SyntheticEvent) => {
  event.preventDefault();
  event.stopPropagation();
};
/**
 * A page that was left while the next one is still being prepared: it is drawn as it was, and takes
 * no press and no keyboard. Not `inert`, which has the browser work out the styles of the whole page
 * again (8 to 16 ms on a long conversation), in the frame that answers the press.
 */
const TAKES_NOTHING = {
  onPointerDownCapture: refuse,
  onMouseDownCapture: refuse,
  onClickCapture: refuse,
  onFocusCapture: ({ target }: FocusEvent<HTMLElement>) => {
    target.blur();
    holdWhatIsTyped();
  },
};

/**
 * What a box on the window's top row takes to drag the window, every control on it left out (the
 * kit's `data-window-drag`). Nothing in a browser.
 */
export const windowDrag = () => (windowBridge() === null ? {} : { "data-window-drag": "" });

/**
 * A page under the window's top row, with its header on that row (the kit's `PageBar`, placed by
 * window-chrome.css). On a phone, or `off`, the header stays in the page.
 */
export function PageUnderRow({ off = false, children }: { off?: boolean; children: ReactNode }) {
  const phone = useIsMobile();
  const inPage = off || phone;
  return (
    <TitleRowContext value={!inPage}>
      <PageBar disabled={inPage} windowDrag={windowBridge() !== null} data-beside-sidebar="">
        {children}
      </PageBar>
    </TitleRowContext>
  );
}

/**
 * Whether an event is on the edge between two panes. Taking it to size them works in neither, so
 * the pane at work stays the one: another in its place renders all that shows it, which would hold
 * up the first frame of the drag.
 */
const onEdge = (target: EventTarget) =>
  target instanceof Element && target.closest('[data-dock-edge], [role="separator"]') !== null;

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
  const slotRef = useRef<HTMLDivElement>(null);
  // Still drawn, but left: the page that was pressed is on its way.
  const left = usePageLeft(page, shown, place?.host ?? null);
  useLayoutEffect(() => {
    const holder = document.activeElement;
    if (left && holder instanceof HTMLElement && slotRef.current?.contains(holder)) holder.blur();
  }, [left]);
  // What the page opens over the window (a dialog, a menu) hangs outside this box, in a layer of the
  // page's own, which comes and goes with it.
  const [overlays] = useState(() => new PageOverlays());
  const now = useRef({ shown, left, focused });
  now.current = { shown, left, focused };
  useLayoutEffect(
    () =>
      followPage(overlays, {
        place: () => placeOf(slotRef.current, now.current),
        focused: () => now.current.focused,
      }),
    [overlays],
  );
  useLayoutEffect(settleOverlays, [shown, left]);
  // A slot its parent drops while it is on screen (an app's window closed, a stand-in replaced)
  // fades out where it stood rather than vanishing, except when the page changes with it.
  useLayoutEffect(() => {
    const slot = slotRef.current;
    return () =>
      leaveInPlace(
        slot,
        (area) => area instanceof HTMLElement && area.dataset.pageSwitch !== undefined,
      );
  }, []);
  const [lingering, setLingering] = useState(false);
  const [wasShown, setWasShown] = useState(shown);
  // Each return to the front, counted: one that lands mid-fade finds the Activity still visible.
  const [arrival, setArrival] = useState(0);
  if (wasShown !== shown) {
    setWasShown(shown);
    setLingering(!shown);
    if (shown) setArrival((n) => n + 1);
  }
  // Left, and pressed again before the other page was there: that is a return to it too.
  const [wasLeft, setWasLeft] = useState(left);
  if (wasLeft !== left) {
    setWasLeft(left);
    if (!left && shown) setArrival((n) => n + 1);
  }
  // A page leaving stays drawn (its Activity visible) until the arriving one is settled, though it
  // is out of sight well before: hiding it tears down the effects of a whole transcript, work that
  // would otherwise land in the arriving page's frames.
  useLayoutEffect(() => {
    if (!lingering) return;
    const wait = slotRef.current ? springMs(slotRef.current, "effects-default") : 0;
    if (!wait) {
      setLingering(false);
      return;
    }
    return onceLeft(
      () => slotRef.current,
      wait,
      () => setLingering(false),
    );
  }, [lingering]);
  // An app's window drawn by the page area rather than by the running app is its stand-in while
  // the app starts: the running app's own slot replaces it a moment later. It stays clear for one
  // effects.default beat before it fades in, so a quick start goes straight to the app (no
  // stand-in flashed and cut mid-fade); a slow or failed start still shows it.
  const standIn = !keepRunning && page?.kind === "window" && shown;
  const [standInDue, setStandInDue] = useState(false);
  useLayoutEffect(() => {
    if (!standIn) return;
    const slot = slotRef.current;
    const timer = setTimeout(
      () => setStandInDue(true),
      slot ? springMs(slot, "effects-default") : 0,
    );
    return () => clearTimeout(timer);
  }, [standIn]);
  const veiled = standIn && !standInDue;
  const hidden = !shown && !lingering;
  // A page leaving stays in the workspace it was last shown in: a conversation keeps the dock beside
  // it, and is not laid out again under its own fade.
  const lastShownIn = useRef(workspace);
  if (shown) lastShownIn.current = workspace;
  // An app docked beside a conversation is drawn in its dock's box, and leaves from that box.
  const dockBox = useRef<typeof bounds>(null);
  if (shown) dockBox.current = docked ? bounds : null;
  const box = hidden ? null : dockBox.current;
  const style: CSSProperties = box
    ? {
        left: box.left,
        top: box.top,
        right: "auto",
        bottom: "auto",
        width: box.width,
        height: box.height,
        zIndex: layer("raised"),
      }
    : {};
  // A page leaves under the one arriving (the page area is its own stacking context). A docked app
  // leaves in front, in its own box: the conversation behind it may be staying.
  if (!shown && !box) style.zIndex = layer("behind");
  if (veiled) style.opacity = 0;
  // In a dock the page is a panel's content.
  const content = <PageUnderRow off={docked}>{children}</PageUnderRow>;
  const activate = () => {
    if (page && shown && !focused) workspace.focus(page);
  };
  return (
    <div
      id={slotDomId(id)}
      data-workspace-page={id}
      data-pane={shown ? (docked ? "right" : pair ? "left" : "full") : undefined}
      data-in-dock={shown && docked && bounds?.inRight ? "right" : undefined}
      ref={slotRef}
      className={`absolute inset-0 min-w-0 outline-none ${shown ? SLOT_ENTER : SLOT_LEAVE} ${SLOT_AT_ONCE} ${hidden ? "invisible" : ""}`}
      inert={!shown}
      style={style}
      onPointerDownCapture={({ target }) => {
        if (!onEdge(target)) activate();
      }}
      onFocusCapture={({ target }) => {
        if (!onEdge(target)) activate();
      }}
      {...(left && TAKES_NOTHING)}
    >
      <PageWorkspaceContext.Provider value={hidden ? workspace : lastShownIn.current}>
        <PageIdentity.Provider value={page}>
          <PaneFocus.Provider value={focused}>
            <PageArrival.Provider value={arrival}>
              <PageOverlaysProvider value={overlays}>
                {keepRunning ? (
                  content
                ) : (
                  <Activity mode={shown || lingering ? "visible" : "hidden"}>{content}</Activity>
                )}
              </PageOverlaysProvider>
            </PageArrival.Provider>
          </PaneFocus.Provider>
        </PageIdentity.Provider>
      </PageWorkspaceContext.Provider>
      {docked && bounds?.onEdge && <DockAppEdge id={id} />}
    </div>
  );
}
