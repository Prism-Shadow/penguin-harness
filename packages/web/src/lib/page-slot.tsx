import {
  Activity,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import { PageBar, useIsMobile } from "@prismshadow/penguin-kit";
import { layer } from "@prismshadow/penguin-ui";
import {
  DockAppEdge,
  useDockBounds,
  usePanelPlace,
  sessionAppPair,
  slotDomId,
  contextualDockPage,
} from "./session-app-dock";
import { PaneFocus, PageArrival, PageIdentity } from "./page-focus";
import { usePageWorkspace } from "./page-workspace-context";
import { leaveInPlace, springMs } from "./swap-fade";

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
 * The slot's cross-fade: a page coming on screen fades in, and the one it replaces fades out
 * where it stands before it hides, both on the kit's effects.default spring (effects.fast under
 * reduced motion, `!` so it outranks the kit's reduced-motion jump: ML5 keeps a plain fade). A
 * view transition, when the router plays one, photographs the change instead (styles.css turns
 * this off meanwhile), so the two never fade the same page twice.
 */
const SLOT_FADE =
  "transition-opacity duration-(--duration-spring-effects-default) ease-(--ease-spring-effects-default) motion-reduce:duration-(--duration-spring-effects-fast)! motion-reduce:ease-(--ease-spring-effects-fast)! starting:opacity-0";

/**
 * A page under the window's top row, with its header on that row (the kit's `PageBar`, placed by
 * window-chrome.css). On a phone, or `off`, the header stays in the page.
 */
export function PageUnderRow({ off = false, children }: { off?: boolean; children: ReactNode }) {
  const phone = useIsMobile();
  return (
    <PageBar disabled={off || phone} data-beside-sidebar="">
      {children}
    </PageBar>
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
  // A page leaving stays drawn (its Activity visible) until its fade has run.
  const slotRef = useRef<HTMLDivElement>(null);
  // A slot its parent drops while it is on screen (an app's window closed, a stand-in replaced)
  // fades out where it stood rather than vanishing.
  useLayoutEffect(() => {
    const slot = slotRef.current;
    return () => leaveInPlace(slot);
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
  useLayoutEffect(() => {
    if (!lingering) return;
    const slot = slotRef.current;
    if (typeof CSSTransition !== "function" || typeof slot?.getAnimations !== "function") {
      setLingering(false);
      return;
    }
    // Defer getAnimations() out of the React commit task into rAF so hiding a page never forces
    // synchronous style recalc of its whole DOM subtree inside commitLayoutEffects.
    const raf = requestAnimationFrame(() => {
      const live = slotRef.current;
      const fading =
        live !== null &&
        live
          .getAnimations()
          .some((a) => a instanceof CSSTransition && a.transitionProperty === "opacity");
      if (!fading) setLingering(false);
    });
    return () => cancelAnimationFrame(raf);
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
  // A docked page stands over the panel's body. Leaving, it keeps the place it had there until its
  // fade has run: the body is another page's by then, or gone.
  const body = docked ? bounds : null;
  const stood = useRef(body);
  if (shown) stood.current = body;
  const box = !shown && lingering ? stood.current : body;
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
  const hidden = !shown && !lingering;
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
      ref={slotRef}
      className={`absolute inset-0 min-w-0 ${SLOT_FADE} ${shown ? "" : hidden ? "pointer-events-none invisible opacity-0" : "pointer-events-none opacity-0"}`}
      inert={!shown}
      style={style}
      onTransitionEnd={(event) => {
        if (event.target === event.currentTarget && event.propertyName === "opacity" && !shown)
          setLingering(false);
      }}
      onTransitionCancel={(event) => {
        if (event.target === event.currentTarget && event.propertyName === "opacity")
          setLingering(false);
      }}
      onPointerDownCapture={({ target }) => {
        if (!onEdge(target)) activate();
      }}
      onFocusCapture={({ target }) => {
        if (!onEdge(target)) activate();
      }}
    >
      <PageIdentity.Provider value={page}>
        <PaneFocus.Provider value={focused}>
          <PageArrival.Provider value={arrival}>
            {keepRunning ? (
              content
            ) : (
              <Activity mode={shown || lingering ? "visible" : "hidden"}>{content}</Activity>
            )}
          </PageArrival.Provider>
        </PaneFocus.Provider>
      </PageIdentity.Provider>
      {docked && bounds?.onEdge && <DockAppEdge id={id} />}
    </div>
  );
}
