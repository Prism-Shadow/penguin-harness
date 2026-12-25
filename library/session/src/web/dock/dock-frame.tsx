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
 * Fullscreen lifts the box out of the flow while the root keeps its place, in three phases the
 * root announces as `data-fullscreen`: ENTERING lifts the box at its docked rect and sends it to
 * the cover's on the next frame; FULL follows the cover live (the navigation column folding, the
 * window resizing, the bottom dock opening under a fullscreen right dock) with no transition;
 * EXITING sends it back to the docked rect, and the box rejoins the flow when the motion
 * ends. The motion is an animation of the box's rect on the kit's spatial spring tokens (a
 * reduced-motion reader's lands at once); a timer past its duration settles a stalled one. Layers that lay content over the dock by coordinates
 * follow the phases through `onFullscreenPhase`: the box is still lifted while it exits.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode, Ref, RefObject } from "react";
import { flushSync } from "react-dom";
import { Dock } from "@prismshadow/penguin-kit";
import { useSwapFade } from "./dock-motion";
import { readToken } from "../lib/motion-token";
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
  /** The lifted box's rect — its inline style; null while it sits in the flow. */
  box: Rect | null;
  /** Entering, before launch: lifted at its docked rect, waiting for the frame that sends it. */
  launch: boolean;
}

const DOCKED: FullscreenState = { phase: "docked", box: null, launch: false };

/** Grace past the motion's duration before the fallback settles a phase (a hidden tab's timeline). */
const SETTLE_SLACK_MS = 100;

/** The lifted box's left edge, for the header's tabs to keep clear of the window's row by. */
const DOCK_LEFT = "--dock-left";

/** The lift's own animation on the box, told apart from anything else animating it. */
const LIFT = "dock-lift";

function sameRect(a: Rect | null, b: Rect): boolean {
  if (a === null) return false;
  return a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height;
}

/** The rect a lifted surface covers: the element the caller names, or the viewport. */
function hostRect(host: HTMLElement | null): Rect {
  if (host === null)
    return { top: 0, left: 0, width: window.innerWidth, height: window.innerHeight };
  const box = host.getBoundingClientRect();
  return { top: box.top, left: box.left, width: box.width, height: box.height };
}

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

/** A kit motion token's value off the root (`--duration-…` in ms, `--ease-…` as written). */
function motionToken(name: string): string {
  return readToken(name);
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
 * The phase machine behind `fullscreen`: `want` is where the caller wants the surface, `jump`
 * whether a change lands at once (no motion, or the dock is closing).
 */
function useFullscreenPhase(
  want: boolean,
  jump: boolean,
  boxRef: RefObject<HTMLDivElement | null>,
  rootOf: () => HTMLElement | null,
  fullscreenHost: (() => HTMLElement | null) | undefined,
  onFullscreenPhase: ((phase: DockFullscreenPhase | null) => void) | undefined,
): FullscreenState {
  const [state, setState] = useState<FullscreenState>(DOCKED);
  const { phase, launch } = state;

  const hostRef = useRef(fullscreenHost);
  const reportRef = useRef(onFullscreenPhase);
  const rootRef = useRef(rootOf);
  useLayoutEffect(() => {
    hostRef.current = fullscreenHost;
    reportRef.current = onFullscreenPhase;
    rootRef.current = rootOf;
  });
  const host = useCallback((): Rect => hostRect(hostRef.current?.() ?? null), []);

  // Drive: a layout effect, so a lift measures the docked rect while the box still sits in the
  // flow and the lifted first paint lands at that same rect.
  useLayoutEffect(() => {
    const root = rootRef.current();
    if (root === null) return;
    if (want) {
      if (phase === "full") return;
      const target = host();
      if (jump) {
        setState({ phase: "full", box: target, launch: false });
        return;
      }
      if (phase === "entering") return;
      if (phase === "docked") {
        setState({ phase: "entering", box: dockedRect(root), launch: true });
        return;
      }
      // Exiting: turn it round from wherever it is.
      setState({ phase: "entering", box: target, launch: false });
      return;
    }
    if (phase === "docked") return;
    if (jump || launch) {
      setState(DOCKED);
      return;
    }
    if (phase === "exiting") return;
    const target = dockedRect(root);
    if (sameRect(state.box, target)) {
      setState(DOCKED);
      return;
    }
    setState({ phase: "exiting", box: target, launch: false });
  }, [want, jump, state, phase, launch, host]);

  // Launch: two frames after the lifted box painted at its docked rect, send it to the host's.
  useEffect(() => {
    if (phase !== "entering" || !launch) return;
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        const target = host();
        setState((s) =>
          s.phase !== "entering" || !s.launch
            ? s
            : { phase: sameRect(s.box, target) ? "full" : "entering", box: target, launch: false },
        );
      });
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [phase, launch, host]);

  // Move and settle: the box's inline rect is already the target, so the motion runs from where
  // the box was drawn — mid-flight, where a running lift has it right now; otherwise the last rect
  // it rested at — along the kit's spatial spring, and the phase settles when it finishes (at
  // once with no motion, or on a timer past the duration if the timeline stalls).
  const lastBox = useRef<Rect | null>(null);
  useLayoutEffect(() => {
    if ((phase !== "entering" && phase !== "exiting") || launch) return;
    const box = boxRef.current;
    const target = state.box;
    if (box === null || target === null) return;
    const settle = () =>
      setState((s) => {
        if (s.phase !== phase) return s;
        return phase === "entering" ? { ...s, phase: "full" } : DOCKED;
      });
    const running = box.getAnimations().filter((animation) => animation.id === LIFT);
    const drawn = box.getBoundingClientRect();
    const from: Rect | null =
      running.length > 0
        ? { top: drawn.top, left: drawn.left, width: drawn.width, height: drawn.height }
        : lastBox.current;
    for (const animation of running) animation.cancel();
    const ms = dockTransitionMs();
    if (ms === 0 || from === null || sameRect(from, target)) {
      settle();
      return;
    }
    const motion = box.animate([rectFrame(from), rectFrame(target)], {
      id: LIFT,
      duration: ms,
      easing: motionToken("--ease-spring-spatial-default") || "ease-out",
    });
    let done = false;
    motion.finished.then(
      () => {
        if (!done) settle();
      },
      () => {},
    );
    const timer = window.setTimeout(() => motion.finish(), ms + SETTLE_SLACK_MS);
    return () => {
      done = true;
      window.clearTimeout(timer);
    };
  }, [phase, launch, boxRef, state.box]);
  // The rect the box rests at, read by the next move; after the move above has read it.
  useLayoutEffect(() => {
    lastBox.current = state.box;
  });

  // Full: follow the covered element's rect as it changes, with no transition.
  useEffect(() => {
    if (phase !== "full") return;
    const follow = () => {
      const target = host();
      setState((s) => (s.phase === "full" && !sameRect(s.box, target) ? { ...s, box: target } : s));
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
  }, [phase, host]);

  // Keep the covered part of the host out of keyboard navigation until the surface rejoins the
  // flow; the navigation and other uncovered hosts stay reachable, and so do the panels' switches,
  // which stand over the surface.
  const lifted = phase !== "docked";
  useLayoutEffect(() => {
    if (!lifted) return;
    const frame = rootRef.current();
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
  }, [lifted]);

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
    () => ownRoot.current,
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
  useSwapFade(boxRef, swapKey);
  // Drop `@starting-style` once the initial mount entrance finishes (or if entrance motion is
  // off) so hiding and revealing the enclosing `<Activity>` never re-expands the dock from 0.
  const [entranceDone, setEntranceDone] = useState(!animateEntrance);
  useEffect(() => {
    if (entranceDone) return;
    if (!animate || !open) {
      setEntranceDone(true);
      return;
    }
    const ms = dockTransitionMs();
    if (ms <= 0) {
      setEntranceDone(true);
      return;
    }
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
        if (!entranceDone) setEntranceDone(true);
        boxRef.current?.dispatchEvent(
          new TransitionEvent("transitionend", { propertyName: event.propertyName }),
        );
      }}
      onTransitionCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.propertyName !== "width" && event.propertyName !== "height") return;
        if (!entranceDone) setEntranceDone(true);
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
