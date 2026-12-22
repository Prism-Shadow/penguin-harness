import {
  Activity,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import { layer } from "@prismshadow/penguin-ui";
import { useDockBounds, sessionAppPair, slotDomId, contextualDockPage } from "./session-app-dock";
import { PaneFocus, PageArrival, PageIdentity } from "./page-focus";
import { usePageWorkspace } from "./page-workspace-context";
import { LEAVING, finishEarlierLeaves, leaveInPlace, springMs } from "./swap-fade";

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
 * The slot's fade-through (DESIGN.md §Motion): the page leaving fades out where it stands on the
 * kit's effects.fast spring, and the page coming on screen waits `--delay-fade-through` (half of
 * that, where the old one is all but gone) before it fades in on effects.default, so two pages'
 * texts are never drawn over each other. Under reduced motion both fades stay, on effects.fast,
 * and so does the wait, as in every fade-through of the kit (`!` so they outrank its
 * reduced-motion jump). A switch from one conversation to another (the page area marks it
 * `data-page-switch="conversation"`) is the frequent case, often from the keyboard: the old one
 * goes at once and the new one fades in on effects.fast with no wait, so the switch reads as
 * instant without a cut. A view transition, when the router plays one, photographs the change
 * instead (styles.css turns this off meanwhile), so the two never fade the same page twice.
 */
const SLOT_FADE = "transition-opacity starting:opacity-0";
const SLOT_ENTER =
  "duration-(--duration-spring-effects-default) ease-(--ease-spring-effects-default) delay-(--delay-fade-through) in-data-[page-switch=conversation]:duration-(--duration-spring-effects-fast) in-data-[page-switch=conversation]:ease-(--ease-spring-effects-fast) in-data-[page-switch=conversation]:delay-0 motion-reduce:duration-(--duration-spring-effects-fast)! motion-reduce:ease-(--ease-spring-effects-fast)!";
const SLOT_LEAVE =
  "duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast) motion-reduce:duration-(--duration-spring-effects-fast)! motion-reduce:ease-(--ease-spring-effects-fast)!";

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
  if (!workspace) return children;
  const { layout, current } = workspace;
  const page = layout.pages.find((item) => item.id === id);
  const side = layout.visible.indexOf(id);
  const fullScreen = !!workspace.exitFullScreen;
  const pair = fullScreen ? null : sessionAppPair(layout);
  const docked = pair?.app.id === id;
  const shown =
    !!current &&
    (fullScreen
      ? id === current.id
      : docked
        ? !!bounds && bounds.width > 0 && bounds.height > 0 && !contextualDockPage(pair.app.path)
        : side >= 0 && (!!pair || id === layout.focus));
  const focused = shown && layout.focus === id;
  // A conversation giving way to another conversation goes at once (see SLOT_FADE).
  const cut = !shown && page?.kind === "session" && current?.kind === "session";
  // A page leaving stays drawn (its Activity visible) until its fade has run.
  const slotRef = useRef<HTMLDivElement>(null);
  // A slot its parent drops while it is on screen (an app's window closed, a stand-in replaced)
  // fades out where it stood rather than vanishing. A conversation dropped as another takes its
  // place goes at once here too: the area's mark is read when the change is done, since the slot
  // may go without a render that saw it (its last one still had it on screen).
  const conversation = useRef(false);
  if (page) conversation.current = page.kind === "session";
  useLayoutEffect(() => {
    const slot = slotRef.current;
    return () =>
      leaveInPlace(
        slot,
        (area) =>
          conversation.current &&
          area instanceof HTMLElement &&
          area.dataset.pageSwitch === "conversation",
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
  useLayoutEffect(() => {
    const slot = slotRef.current;
    if (lingering && slot?.parentElement) finishEarlierLeaves(slot.parentElement, slot);
  }, [lingering]);
  useLayoutEffect(() => {
    if (!lingering) return;
    const slot = slotRef.current;
    // A conversation cut away is already transparent, but hiding it (its Activity's effects torn
    // down across a whole transcript) waits as long as a fade would have, so that work does not
    // land in the frames that bring the next conversation up.
    if (cut && slot) {
      const timer = setTimeout(() => setLingering(false), springMs(slot, "effects-default"));
      return () => clearTimeout(timer);
    }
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
  }, [lingering, cut]);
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
  const hidden = !shown && !lingering;
  if (veiled) style.opacity = 0;
  const activate = () => {
    if (page && shown && !focused) workspace.focus(page);
  };
  return (
    <div
      id={slotDomId(id)}
      data-workspace-page={id}
      data-pane={shown ? (pair ? (docked ? "right" : "left") : "full") : undefined}
      ref={slotRef}
      className={`absolute inset-0 min-w-0 ${SLOT_FADE} ${shown ? SLOT_ENTER : `${cut ? "duration-0" : SLOT_LEAVE} pointer-events-none opacity-0 ${hidden ? "invisible" : ""}`}`}
      inert={!shown}
      {...{ [LEAVING]: lingering ? "" : undefined }}
      style={style}
      onTransitionEnd={(event) => {
        if (event.target === event.currentTarget && event.propertyName === "opacity" && !shown)
          setLingering(false);
      }}
      onTransitionCancel={(event) => {
        if (event.target === event.currentTarget && event.propertyName === "opacity")
          setLingering(false);
      }}
      onPointerDownCapture={activate}
      onFocusCapture={activate}
    >
      <PageIdentity.Provider value={page}>
        <PaneFocus.Provider value={focused}>
          <PageArrival.Provider value={arrival}>
            {keepRunning ? (
              children
            ) : (
              <Activity mode={shown || lingering ? "visible" : "hidden"}>{children}</Activity>
            )}
          </PageArrival.Provider>
        </PaneFocus.Provider>
      </PageIdentity.Provider>
    </div>
  );
}
