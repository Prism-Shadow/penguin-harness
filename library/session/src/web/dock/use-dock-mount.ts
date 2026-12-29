/**
 * The mounting of one dock position. A closed dock stays mounted at size 0 (closedDockView), as
 * what it holds is the user's place in the work; the last open view also stays while it slides out.
 * Changes the store marks instant (instantVersion) skip the motion. The store holds the docks of
 * the conversation on screen; another one still mounted keeps those it last had (`live` false).
 * Whether a flip moves is decided at render time: an effect would start a close one frame late.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { prefersReducedMotion, timingOf } from "@prismshadow/penguin-kit";
import { type DockView, dockVersion, instantVersion, subscribeDock } from "./dock-state";

/** How long a dock takes to open or close, as the kit's own does; 0 for less motion. */
export function dockTransitionMs(): number {
  if (typeof document === "undefined" || prefersReducedMotion(document.documentElement)) return 0;
  return Number(timingOf(document.documentElement, "spatial-default").duration) || 0;
}

/**
 * Hears of a change made before it listened: a page kept hidden (`<Activity>`) doesn't listen, its
 * docks are pointed at its conversation before it does again, and React looks for a missed change
 * only as a component mounts.
 */
const followDock = (listener: () => void) => {
  const stop = subscribeDock(listener);
  listener();
  return stop;
};

/** Renders a page's docks again on every dock change, those of its own return included. */
export function useDockChanges(): void {
  useSyncExternalStore(followDock, dockVersion);
}

const NOTHING: DockMount = { view: null, open: false, animateEntrance: false };

export interface DockMount {
  /** The view to render — open, collapsing, or collapsed; null = nothing mounted. */
  view: DockView | null;
  /** False while the mounted view is collapsing on its way out, and once it is away. */
  open: boolean;
  /** Whether this open/close flip plays the transition (false for instant changes). */
  animateEntrance: boolean;
}

/**
 * @param view the store's OPEN view for this position (null when the dock is not open)
 * @param closedView what to keep mounted while it is closed (dock-state's closedDockView)
 * @param live whether the store's docks are this page's now (dock-state's matchesDockOwner)
 */
export function useDockMount(
  view: DockView | null,
  closedView: DockView | null,
  live = true,
): DockMount {
  const open = view !== null;
  const instant = instantVersion();
  // The most recent open view — what a collapse keeps on screen while it slides out.
  const lastView = useRef<DockView | null>(null);
  if (open && live) lastView.current = view;
  /** The current open/close episode and its frozen animate decision; null while not live. */
  const episode = useRef<{ open: boolean; instant: number; animate: boolean } | null>(null);
  /** What this page drew last while the docks were its own. */
  const held = useRef(NOTHING);
  /** True while a closed dock lingers for its collapse; a timer ends it. */
  const lingering = useRef(false);
  const [, bumpTick] = useState(0);

  if (!live) {
    episode.current = null;
    lingering.current = false;
  } else if (episode.current === null) {
    episode.current = { open, instant, animate: false };
  } else if (open !== episode.current.open) {
    const animate = instant === episode.current.instant;
    episode.current = { open, instant, animate };
    lingering.current = !open && animate && lastView.current !== null;
  } else if (instant !== episode.current.instant) {
    // An instant bump without an open flip here (e.g. the other dock moved): track it so
    // it cannot retroactively mark a LATER flip instant.
    episode.current.instant = instant;
  }

  useEffect(() => {
    if (open || !lingering.current) return;
    const timer = window.setTimeout(() => {
      lingering.current = false;
      bumpTick((t) => t + 1); // unmount the lingering node now that the collapse ended
    }, dockTransitionMs());
    return () => window.clearTimeout(timer);
  }, [open]);

  if (episode.current === null) return { ...held.current, animateEntrance: false };
  const { animate } = episode.current;
  if (open) held.current = { view, open: true, animateEntrance: animate };
  else if (lingering.current && lastView.current !== null)
    held.current = { view: lastView.current, open: false, animateEntrance: true };
  else held.current = { view: closedView, open: false, animateEntrance: animate };
  return held.current;
}
