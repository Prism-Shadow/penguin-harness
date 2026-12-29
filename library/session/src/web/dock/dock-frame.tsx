/**
 * A dock surface's frame on the kit's `Dock`: the box that opens from an edge of the page — the
 * bottom (a full-width band) or the right (a column beside the conversation) — holding the header
 * and the shown tab's body, with the resize handle on its inner edge.
 *
 * The kit's `Dock` gives the closed state (mounted at size 0 and inert, so scroll, editors and
 * terminals survive), the content laid out at the settled size while the box opens and closes,
 * the tabs' semantics and the resize handle. The frame adds what the kit's dock does not have yet
 * (P4 kit gaps): a size the caller controls (the store's ratio or width, 0 while entering) apart
 * from the size the content lays out at, and FULLSCREEN — the surface grown as far as its own
 * edge goes, which is the element the caller names.
 *
 * Fullscreen lifts the box out of the flow while the root keeps its place, in phases the root
 * announces as `data-fullscreen`: ENTERING it goes from its docked rect to the cover's, FULL it
 * follows the cover live (the sidebar folding, the window resizing) with no motion, EXITING it goes
 * back and then rejoins the flow. Layers that lay content over the dock by coordinates follow
 * through `onFullscreenPhase`: the box is still lifted while it exits.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode, Ref, RefObject } from "react";
import { flushSync } from "react-dom";
import { Dock, prefersReducedMotion, timingOf, useSwapAnimation } from "@prismshadow/penguin-kit";
import { dockTransitionMs } from "./use-dock-mount";

export type DockEdge = "right" | "bottom";

/** Where a lifted surface is on its way; the root carries it as `data-fullscreen`. */
export type DockFullscreenPhase = "entering" | "full" | "exiting";

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface FullscreenState {
  phase: "docked" | DockFullscreenPhase;
  /** The lifted box's rect, its inline style; null while it sits in the flow. */
  box: Rect | null;
}

const DOCKED: FullscreenState = { phase: "docked", box: null };

/** What a timer waits past a motion, so it never ends one early. */
const SETTLE_SLACK_MS = 100;

/** The lifted box's left edge, for the header's tabs to keep clear of the window's row by. */
const DOCK_LEFT = "--dock-left";

function sameRect(a: Rect, b: Rect): boolean {
  return a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height;
}

const rectOf = (element: Element): Rect => element.getBoundingClientRect();

/** The rect a lifted surface covers: the element the caller names, or the viewport. */
const hostRect = (host: HTMLElement | null): Rect =>
  host === null
    ? { top: 0, left: 0, width: window.innerWidth, height: window.innerHeight }
    : rectOf(host);

/**
 * The content box's docked rect, read off the root, which keeps its place and size through
 * every phase (it is the placeholder once the box lifts). The client box leaves out the open
 * state's border.
 */
function dockedRect(root: HTMLElement): Rect {
  const box = root.getBoundingClientRect();
  return {
    top: box.top + root.clientTop,
    left: box.left + root.clientLeft,
    width: root.clientWidth,
    height: root.clientHeight,
  };
}

function rectFrame(rect: Rect): Keyframe {
  return {
    top: `${rect.top}px`,
    left: `${rect.left}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    [DOCK_LEFT]: `${rect.left}px`,
  };
}

/**
 * The phases behind `fullscreen`: `want` is where the caller wants the surface, `jump` whether a
 * change lands at once (no motion, or the dock is closing).
 */
function useFullscreenPhase(
  want: boolean,
  jump: boolean,
  boxRef: RefObject<HTMLDivElement | null>,
  rootRef: RefObject<HTMLElement | null>,
  fullscreenHost: (() => HTMLElement | null) | undefined,
  onFullscreenPhase: ((phase: DockFullscreenPhase | null) => void) | undefined,
): FullscreenState {
  const [state, setState] = useState(DOCKED);
  const { phase } = state;
  const hostRef = useRef(fullscreenHost);
  const reportRef = useRef(onFullscreenPhase);
  useLayoutEffect(() => {
    hostRef.current = fullscreenHost;
    reportRef.current = onFullscreenPhase;
  });

  // The box takes its new place in this commit, and an animation brings it there from where it is
  // drawn: from the flow, or from the middle of the way it was on.
  const lift = useRef<Animation | null>(null);
  const wanted = useRef(false);
  useLayoutEffect(() => {
    const [root, box] = [rootRef.current, boxRef.current];
    if (root === null || box === null) return;
    if (want === wanted.current && !(jump && lift.current)) return;
    wanted.current = want;
    const from = rectOf(box);
    lift.current?.cancel();
    lift.current = null;
    const to = want ? hostRect(hostRef.current?.() ?? null) : dockedRect(root);
    const rest: FullscreenState = want ? { phase: "full", box: to } : DOCKED;
    const timing = timingOf(root, "spatial-default");
    if (jump || prefersReducedMotion(root) || !timing.duration || sameRect(from, to))
      return setState(rest);
    setState({ phase: want ? "entering" : "exiting", box: to });
    const motion = box.animate([rectFrame(from), rectFrame(to)], timing);
    lift.current = motion;
    motion.finished.then(
      () => {
        lift.current = null;
        setState(rest);
      },
      () => {},
    );
  }, [want, jump, boxRef, rootRef]);
  // A page put away in the middle of the way has it behind it when it comes back.
  useLayoutEffect(() => () => lift.current?.finish(), []);

  // Full: follow the covered element's rect as it changes, with no transition.
  useEffect(() => {
    if (phase !== "full") return;
    const follow = () => {
      const target = hostRect(hostRef.current?.() ?? null);
      setState((s) => (s.box && !sameRect(s.box, target) ? { ...s, box: target } : s));
    };
    const element = hostRef.current?.() ?? null;
    // Still in the frame that has the element's new size: a fold of the sidebar carries what is in the
    // box from the place it has in that frame.
    const observer = element === null ? null : new ResizeObserver(() => flushSync(follow));
    if (element !== null) observer?.observe(element);
    window.addEventListener("resize", follow);
    follow();
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", follow);
    };
  }, [phase]);

  // Keep the covered part of the host out of keyboard navigation until the surface rejoins the
  // flow; the navigation and other uncovered hosts stay reachable, and so do the panels' switches,
  // which stand over the surface.
  const lifted = phase !== "docked";
  useLayoutEffect(() => {
    if (!lifted) return;
    const frame = rootRef.current;
    const cover = hostRef.current?.();
    if (!frame || !cover || frame.parentElement !== cover) return;
    const background = Array.from(cover.children).filter(
      (node): node is HTMLElement =>
        node instanceof HTMLElement &&
        node !== frame &&
        !node.inert &&
        !node.hasAttribute("data-panel-switches"),
    );
    for (const node of background) node.inert = true;
    return () => {
      for (const node of background) node.inert = false;
    };
  }, [lifted, rootRef]);

  // Report each phase once it is in the DOM, never the initial docked state.
  const reported = useRef<DockFullscreenPhase | null>(null);
  useLayoutEffect(() => {
    const current = phase === "docked" ? null : phase;
    if (current === reported.current) return;
    reported.current = current;
    reportRef.current?.(current);
  }, [phase]);

  return state;
}

/**
 * The size a right dock's content is laid out at: the settled one while the dock stands. Where a
 * sidebar opens in its place, the row is narrower before the dock is gone, and as the sidebar
 * leaves, not yet wide again while the dock comes. So the content goes and comes at the size it
 * last stood at, and is not laid out anew under the reader's eyes. A dock the person closes has
 * nothing to wait for: the row it comes back to is as wide as it will be.
 */
function useSizeKept(keptBack: boolean, open: boolean, size: number): number {
  const kept = useRef({ size, window: window.innerWidth, coming: false });
  const [, settle] = useState(0);
  const last = kept.current;
  if (!open && keptBack) last.coming = true;
  // In a narrower window there is no room for the size it stood at.
  else if (!open || !last.coming || size >= last.size || window.innerWidth < last.window)
    kept.current = { size, window: window.innerWidth, coming: false };
  useEffect(() => {
    if (!open || !kept.current.coming) return;
    // The row may stay narrower than it was.
    const timer = window.setTimeout(() => {
      kept.current.coming = false;
      settle((n) => n + 1);
    }, dockTransitionMs() + SETTLE_SLACK_MS);
    return () => window.clearTimeout(timer);
  }, [open]);
  return kept.current.size;
}

export interface DockFrameProps {
  position: DockEdge;
  /** False while the dock collapses on its way out: it stays mounted at size 0, inert. */
  open: boolean;
  /**
   * The open box's size as CSS: the bottom dock's height, the right dock's width. Its percentages
   * are of the element the dock stands in, so the box follows that element at once; a new text here
   * is what moves it.
   */
  size: string;
  /** The settled size the content lays out at (px), whatever the box is passing through. */
  contentSize: number;
  /** Not open because it makes room for the sidebar: it comes back once that is put away. */
  keptBack?: boolean;
  /** Whether a change of `size` — and a fullscreen flip — animates. */
  animate: boolean;
  /** Whether initial mount expands from 0 via `@starting-style` rather than landing at full size. */
  animateEntrance?: boolean;
  /** The shown tab (the kit `Dock`'s tabs value); null while the dock has no tabs. */
  value: string | null;
  onValueChange: (value: string) => void;
  /** The kit's `DockClose` (and anything else that closes the kit's dock): hide this surface. */
  onHide: () => void;
  /** The header (`DockHeader`, with the tab list and the actions). */
  header: ReactNode;
  /** The shown tab's body (`DockContent`s), or the start page while the dock has no tabs. */
  children: ReactNode;
  /** The resize handle (`DockResizeHandle`), shown while open and docked. */
  handle?: ReactNode;
  /** Layers that belong to the dock but float over the page (a drag overlay). */
  overlays?: ReactNode;
  /** The root's node: the resize handle measures it, and a drop preview finds it. */
  rootRef?: Ref<HTMLDivElement>;
  /** The surface covers its host instead of sitting in the flow. */
  fullscreen?: boolean;
  /** The element a fullscreen surface covers; the viewport when absent or null. */
  fullscreenHost?: () => HTMLElement | null;
  /** Each change of the fullscreen phase, once it is in the DOM; null back in the flow. */
  onFullscreenPhase?: (phase: DockFullscreenPhase | null) => void;
  /**
   * What the surface is showing as a whole (its start page or its tabs): a change swaps the
   * header and body together, and the box fades its new contents in.
   */
  swapKey?: unknown;
}

export function DockFrame({
  position,
  open,
  size,
  contentSize,
  keptBack = false,
  animate,
  animateEntrance = false,
  value,
  onValueChange,
  onHide,
  header,
  children,
  handle,
  overlays,
  rootRef,
  fullscreen = false,
  fullscreenHost,
  onFullscreenPhase,
  swapKey,
}: DockFrameProps) {
  const ownRoot = useRef<HTMLDivElement | null>(null);
  const setRoot = useCallback(
    (node: HTMLDivElement | null) => {
      ownRoot.current = node;
      if (typeof rootRef === "function") rootRef(node);
      else if (rootRef) (rootRef as { current: HTMLDivElement | null }).current = node;
    },
    [rootRef],
  );
  const boxRef = useRef<HTMLDivElement | null>(null);
  const { phase, box } = useFullscreenPhase(
    fullscreen && open,
    !animate || !open,
    boxRef,
    ownRoot,
    fullscreenHost,
    onFullscreenPhase,
  );
  const lifted = phase !== "docked";
  // What the right dock does, on the row it shares with the conversation: the row's rules read it
  // there. A `:has()` over the row would go through the whole transcript at every word. React has set
  // the dock's own state by now and nothing is drawn yet, so the two change in one frame.
  const onRow = position === "right" && open ? (lifted ? phase : "open") : null;
  useLayoutEffect(() => {
    const row = ownRoot.current?.closest<HTMLElement>("[data-dock-row]");
    if (!row || onRow === null) return;
    row.dataset.rightDock = onRow;
    return () => {
      delete row.dataset.rightDock;
    };
  }, [onRow]);
  const laidOutAt = useSizeKept(keptBack, open, contentSize);
  useSwapAnimation(boxRef, swapKey);
  // Drop `@starting-style` once the initial mount entrance finishes (or if entrance motion is
  // off) so hiding and revealing the enclosing `<Activity>` never re-expands the dock from 0.
  const [entranceDone, setEntranceDone] = useState(!animateEntrance);
  useEffect(() => {
    if (entranceDone) return;
    const ms = animate && open ? dockTransitionMs() : 0;
    if (ms === 0) return setEntranceDone(true);
    const timer = window.setTimeout(() => setEntranceDone(true), ms + SETTLE_SLACK_MS);
    return () => window.clearTimeout(timer);
  }, [entranceDone, animate, open]);

  // Lifted: a fixed box at the rect the phase machine gives it (it paints over the page that comes
  // before it, and the kit's popups still open over it), moved along the kit's spatial spring
  // while it enters or exits. In the flow:
  // the box the header and body lay out in.
  const boxStyle =
    lifted && box !== null
      ? ({
          top: box.top,
          left: box.left,
          width: box.width,
          height: box.height,
          [DOCK_LEFT]: `${box.left}px`,
        } as CSSProperties)
      : undefined;

  // The kit `Dock`'s CSS owns the box's width or height, open and closed, so `@starting-style` can
  // animate the initial mount from 0 without an inline size in its way or a forced layout read.
  const rootStyle = {
    "--dock-size": `${laidOutAt}px`,
    "--dock-box": size,
  } as CSSProperties;

  return (
    <Dock
      ref={setRoot}
      side={position}
      topRow={position === "right"}
      open={open}
      onOpenChange={(next) => {
        if (!next) onHide();
      }}
      value={value}
      onValueChange={(next) => {
        if (typeof next === "string") onValueChange(next);
      }}
      data-testid="dock"
      // A bottom dock spans the page, so its start moves with the content card's (shell-fold.tsx).
      // Lifted, its box is what moves: a fixed box is placed by the root once that is carried.
      data-position={position}
      data-open={open}
      data-fullscreen={lifted ? phase : undefined}
      style={rootStyle}
      appear={animate && animateEntrance && !entranceDone}
      className={animate ? undefined : "transition-none"}
      // The kit's dock opens and closes by its own size; what lays content over a panel by
      // coordinates (a session app's page) re-measures on the content box's transition end, so
      // the box hears of the dock's arriving too.
      onTransitionEnd={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.propertyName !== "width" && event.propertyName !== "height") return;
        boxRef.current?.dispatchEvent(
          new TransitionEvent("transitionend", { propertyName: event.propertyName }),
        );
      }}
    >
      {open && !lifted && handle}
      {/* The lifted box's parent names the phase: a layer finds every lifted box as
          `[data-fullscreen] > [data-dock-content]` (the kit's dock wraps its children). */}
      <div data-fullscreen={lifted ? phase : undefined} className="contents">
        <div
          ref={boxRef}
          data-dock-content
          style={boxStyle}
          className={
            lifted
              ? // Its own layer above the window's content: a stuck chat head or a floating
                // control is positioned too, and with no z-index the lifted box would paint under it.
                "fixed z-dock flex flex-col overflow-hidden bg-background"
              : "relative flex min-h-0 flex-1 flex-col overflow-hidden"
          }
        >
          {header}
          <div data-dock-body="" className="flex min-h-0 flex-1 flex-col">
            {children}
          </div>
        </div>
      </div>
      {overlays}
    </Dock>
  );
}
