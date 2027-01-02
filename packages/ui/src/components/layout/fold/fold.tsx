/**
 * The one disclosure body that mounts on open and folds both ways: a work group's rows and each
 * row's own body inside it (a tool call's output, a thinking step's text), the sidebar's folding
 * nav entries, a session group's rows, a lazy folder's, a Trace's task and event bodies.
 *
 * The body is a one-row grid whose track goes between `0fr` and `1fr`, never `auto`, and it
 * carries `data-layout-motion`, so the theme's layout tokens time it (Frost a long ease-out,
 * Primer a short in-out, Console four steps) and reduced motion stills it. The component writes
 * no duration, easing or keyframe: it names its phase in `data-fold`, and the theme foundation
 * (`theme.css`) turns the phase into a track — `1fr` open, `0fr` closing, and an `@starting-style`
 * of `0fr` for a body opened after mount, so it enters without a two-render dance (a browser
 * without `@starting-style` simply opens it at once).
 *
 * Closed and finished, nothing is rendered. A body that mounts open is `settled` and does not
 * tween, so a page load moves nothing. Closing keeps the body mounted and `inert` until the
 * track's own transition ends or is cancelled — or lets it go at once when none runs: a zero
 * duration, a hidden ancestor, or a fold turned back before its entrance has moved the track.
 *
 * The body is held to the box's width (`min-w-0`). The grid's one column is `auto`, and an `auto`
 * column grows to its item's minimum width — which, left automatic, is the body's min-content
 * width: a row that truncates its text with `nowrap` counts at its full text width there. Such a
 * body would come out wider than the fold, its right edge past the box (and clipped by any card
 * around it), its rows never truncating where the box ends.
 *
 * The clip is on the track's own box, and only while it moves. Between `0fr` and `1fr` a browser
 * gives the box f of the content's height but the row only f² of it (a flex track under one `fr`
 * is sized against the box's own intrinsic size), so a body clipped at its row would vanish ahead
 * of the space it leaves, a blank band below it; clipped at the box, what shows is always the
 * box. At rest nothing clips, so a focus ring or a row's shadow may paint past it; and it is
 * `overflow: clip`, never `hidden`, since a hidden box would become the scroll container its
 * sticky rows stick to. Content that grows inside an open fold is not a transition — only the
 * track value tweens — so rows arriving in a running group never animate height.
 *
 * `children` may be a function, called only while the body renders, for a body that costs
 * something to build when it is folded away (a session group's rows).
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { foldStart, foldStep } from "./fold-phase";
import type { FoldPhase } from "./fold-phase";

export interface FoldProps {
  /** The body shows. */
  open: boolean;
  /** Called once a close has finished and the body has left (after the tween, or at once). */
  onClosed?: () => void;
  /** Classes on the folding track, the outer box. */
  className?: string;
  /**
   * Classes on the box that holds the children: a list's own layout goes here (a tree, its
   * dividers), since its rows are this box's children.
   */
  bodyClassName?: string;
  /** The track's slot in its host's anatomy (`body` under an activity card's head). */
  "data-slot"?: string;
  children?: ReactNode | (() => ReactNode);
}

/** The track's transition: the one the phase machine waits on. */
const TRACK = "grid-template-rows";

/** The track's transition, when one runs. Asking has the browser apply the new style first. */
function trackTransition(track: HTMLElement): Animation | undefined {
  return track
    .getAnimations?.()
    .find((animation) => (animation as Partial<CSSTransition>).transitionProperty === TRACK);
}

export function Fold({
  open,
  onClosed,
  className = "",
  bodyClassName = "",
  "data-slot": slot,
  children,
}: FoldProps) {
  const [phase, setPhase] = useState<FoldPhase>(() => foldStart(open));
  const trackRef = useRef<HTMLDivElement>(null);
  const shownOpen = useRef(open);
  const lastPhase = useRef(phase);

  // A change of `open` steps the machine before paint: a close reads the track's duration, so a
  // fold with nothing to wait for leaves in the same frame.
  useLayoutEffect(() => {
    if (shownOpen.current === open) return;
    shownOpen.current = open;
    const track = trackRef.current;
    const duration =
      open || track === null || track.getClientRects().length === 0
        ? undefined
        : getComputedStyle(track).transitionDuration;
    setPhase((current) => foldStep(current, { open, duration }));
  }, [open]);

  // A phase that moves is over when the track's transition is, and at once when none runs. The
  // transition itself is asked, not its events: until the browser has drawn a first frame of it,
  // which can take a while on a busy page, it is dropped without one. A fold turned back that
  // early is at its end already and gets no other transition; a page hidden that early just
  // loses it.
  useLayoutEffect(() => {
    const track = trackRef.current;
    if (track === null || (phase !== "open" && phase !== "closing")) return;
    let waiting = true;
    const over = () => {
      if (waiting) setPhase((current) => foldStep(current, { ended: true }));
    };
    const transition = trackTransition(track);
    if (transition === undefined) over();
    else transition.finished.then(over, over);
    return () => {
      waiting = false;
    };
  }, [phase]);

  useEffect(() => {
    const was = lastPhase.current;
    lastPhase.current = phase;
    if (phase === "closed" && was !== "closed") onClosed?.();
  }, [phase, onClosed]);

  if (phase === "closed") return null;

  const trackClass = ["grid", phase === "settled" ? "" : "overflow-clip", className]
    .filter((part) => part !== "")
    .join(" ");
  const bodyClass = ["min-h-0 min-w-0", bodyClassName].filter((part) => part !== "").join(" ");
  return (
    <div
      ref={trackRef}
      data-layout-motion
      data-fold={phase}
      {...(slot !== undefined ? { "data-slot": slot } : {})}
      className={trackClass}
    >
      <div
        className={bodyClass}
        data-sheet-phase={phase === "settled" ? undefined : phase}
        inert={phase === "closing"}
      >
        {typeof children === "function" ? children() : children}
      </div>
    </div>
  );
}
