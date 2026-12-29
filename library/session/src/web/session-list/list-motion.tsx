/**
 * Presence for the list's small swaps (DESIGN.md §Motion): the header's label trading places with
 * the search field, a row's state mark coming, going or changing, a "more" row turning into its
 * loading line. Rows themselves insert, leave and reorder through the kit's `MotionList`; these are
 * the pieces inside a row or a header that stays.
 *
 * Both run on the Web Animations API with the kit's spring tokens read from the stylesheet
 * (`--duration-spring-*`, `--ease-spring-*`), so no timing is written here. Under
 * `prefers-reduced-motion` only the fade stays, on effects.fast. The first render never animates.
 */
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { flushSync } from "react-dom";
import { cn, fadeIn, fadeOut, usePresence } from "@prismshadow/penguin-kit";

/**
 * Contents that trade places in one spot (the list's label and its search field, a row's spinner
 * and its unread dot, a folder closing): the old contents stay, stacked in the same grid cell and
 * inert, while they fade out on effects.fast, and the new ones fade in over them on
 * effects.default. Nothing is cut and nothing moves. `swapKey` names what is shown; the first
 * render never animates. `className` is the box's own layout, `layerClassName` each layer's.
 */
export function CrossFade({
  swapKey,
  inline = false,
  className,
  layerClassName,
  children,
}: {
  swapKey: string | number | boolean;
  /** A `span` box, for a mark inside a line or a button. */
  inline?: boolean;
  className?: string;
  layerClassName?: string;
  children: ReactNode;
}) {
  const key = String(swapKey);
  const [shown, setShown] = useState(key);
  const [leaving, setLeaving] = useState<{ key: string; node: ReactNode } | null>(null);
  // What the current layer held on the last commit: it is what leaves when the key changes.
  const lastNode = useRef<ReactNode>(children);
  if (key !== shown) {
    setShown(key);
    setLeaving({ key: shown, node: lastNode.current });
  }
  useLayoutEffect(() => {
    lastNode.current = children;
  });
  const currentRef = useRef<HTMLElement>(null);
  const leavingRef = useRef<HTMLElement>(null);
  const leavingKey = leaving?.key;
  useLayoutEffect(() => {
    if (leavingKey === undefined) return;
    const out = leavingRef.current ? fadeOut(leavingRef.current) : undefined;
    const into = currentRef.current ? fadeIn(currentRef.current) : undefined;
    if (!out) {
      into?.cancel();
      setLeaving(null);
      return;
    }
    let cancelled = false;
    out.finished.then(
      () => {
        // Gone in the frame its fade ends, not a render later.
        if (!cancelled) flushSync(() => setLeaving(null));
      },
      () => {},
    );
    return () => {
      cancelled = true;
      out.cancel();
      into?.cancel();
    };
  }, [leavingKey, shown]);
  const Tag = inline ? "span" : "div";
  const layer = cn("col-start-1 row-start-1 min-w-0", layerClassName);
  return (
    <Tag className={cn("grid", className)}>
      {leaving !== null && leaving.key !== key && (
        <Tag
          key={leaving.key}
          ref={leavingRef as RefObject<never>}
          inert
          aria-hidden
          className={cn(layer, "pointer-events-none")}
        >
          {leaving.node}
        </Tag>
      )}
      <Tag key={key} ref={currentRef as RefObject<never>} className={layer}>
        {children}
      </Tag>
    </Tag>
  );
}

/**
 * A mark inside a line (a pin on a group head) that fades in and out instead of popping: shown
 * while `show`, it keeps what it last held while it leaves.
 */
export function FadeMark({
  show,
  className,
  children,
}: {
  show: boolean;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [kept, setKept] = useState<ReactNode>(children);
  if (show && children !== kept) setKept(children);
  const mounted = usePresence(ref, show);
  if (!mounted) return null;
  return (
    <span ref={ref} className={className}>
      {show ? children : kept}
    </span>
  );
}
