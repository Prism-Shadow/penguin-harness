/**
 * Mount state of one dock position, giving open/close its animation without giving one to
 * changes that must be instant.
 *
 * The node OUTLIVES the collapse. What a dock holds is the user's place in the work — the
 * file open in the preview, an editor draft, a running shell — and hiding a dock is a
 * gesture about the surface, not about that work, so a collapsed dock stays mounted at zero
 * size on the store's closedDockView and comes back exactly as it was. It unmounts only
 * when there is nothing left to keep (no tabs at all).
 *
 * The store's dockViews() only lists OPEN docks, so a collapse transition needs a view for
 * the frames it plays over: the hook keeps the LAST OPEN view mounted (open=false, sliding
 * to zero) for the transition's duration, which is also what carries an empty dock (its start
 * page) through its exit. Changes the store marks instant (scope switches, cross-dock moves —
 * see instantVersion) skip the animation in both directions.
 *
 * The store holds the docks of the conversation on screen; every conversation still mounted reads
 * it. One that is not on screen, or not yet, keeps the docks it last had (`live` false): the page
 * being left stands whole until it is gone, and the one come back to has its docks in its first
 * frame. A dock that was open when the conversation came on screen did not open there, so nothing
 * plays for it; only an open or close while it is on screen is a gesture.
 *
 * The animate/linger decision is frozen AT RENDER TIME of the open/close flip (a ref
 * adjusted during render — deterministic for a given store state, so a re-render replays
 * it identically): an effect would decide only after the flip already painted, which for
 * a close means the transition would start a frame late.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { readToken } from "../lib/motion-token";
import { type DockView, dockVersion, instantVersion, subscribeDock } from "./dock-state";

/**
 * The one duration of the dock choreography: the kit dock's expand and collapse transitions
 * (`.pk-dock` runs width and height on the spatial.default spring) and the exit linger here, read
 * off the same token so the two cannot drift. 0 for a reader who asked for less motion: the kit's
 * reduced-motion rule lands the size at once, so there is nothing to linger for.
 */
export function dockTransitionMs(): number {
  if (typeof window === "undefined") return 0;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return 0;
  const value = readToken("--duration-spring-spatial-default");
  const number = parseFloat(value);
  if (!Number.isFinite(number)) return 0;
  return value.endsWith("ms") ? number : number * 1000;
}

/**
 * Hears of a change made before it listened. A page kept hidden (`<Activity>`) doesn't listen, and
 * on its return the docks are pointed at its conversation in a layout effect, before it listens
 * again. React looks for a missed change only when a component mounts, not when it is shown again.
 * Telling the listener works only with a snapshot that never comes back to an earlier value, as
 * `dockVersion`: React compares it with the one from before the page was hidden.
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
