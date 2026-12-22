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
import {
  Component,
  createRef,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import { SidebarMenu, cn } from "@prismshadow/penguin-kit";
import { layer } from "@prismshadow/penguin-ui";

import { reducedMotion, tokenEase, tokenMs } from "../lib/motion-token";

/** A kit spring (`effects-default`, `effects-fast`) as Web Animations timing, from its tokens. */
function timing(spring: string): KeyframeAnimationOptions {
  return {
    duration: tokenMs(`--duration-spring-${spring}`),
    easing: tokenEase(`--ease-spring-${spring}`),
  };
}

function reduced(el: Element): boolean {
  return (
    el.ownerDocument.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches ?? false
  );
}

function fade(el: HTMLElement, out: boolean): Animation | undefined {
  if (typeof el.animate !== "function") return undefined;
  const t = timing(out || reduced(el) ? "effects-fast" : "effects-default");
  if (!t.duration) return undefined;
  return el.animate(
    { opacity: out ? ["1", "0"] : ["0", "1"] },
    out ? { ...t, fill: "forwards" } : t,
  );
}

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
    const out = leavingRef.current ? fade(leavingRef.current, true) : undefined;
    const into = currentRef.current ? fade(currentRef.current, false) : undefined;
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
 * Keeps a conditionally shown element mounted while it fades out: render it while the returned
 * value is true and give it `ref`. It fades in when `show` turns true (not on the first render) and
 * out on effects.fast before it unmounts. Turning `show` back on mid-exit cancels the exit.
 */
export function useFadePresence(ref: RefObject<HTMLElement | null>, show: boolean): boolean {
  const [mounted, setMounted] = useState(show);
  const first = useRef(true);
  const leaving = useRef(false);
  const running = useRef<Animation | undefined>(undefined);
  if (show && !mounted) setMounted(true);
  useLayoutEffect(() => {
    const isFirst = first.current;
    first.current = false;
    const wasLeaving = leaving.current;
    leaving.current = false;
    running.current?.cancel();
    running.current = undefined;
    const el = ref.current;
    if (show) {
      // Back on mid-exit: the exit is cancelled and the element is simply there again.
      if (!isFirst && !wasLeaving && el) running.current = fade(el, false);
      return;
    }
    if (!mounted) return;
    const out = el ? fade(el, true) : undefined;
    if (!out) {
      setMounted(false);
      return;
    }
    running.current = out;
    leaving.current = true;
    let cancelled = false;
    out.finished.then(
      () => {
        if (!cancelled) flushSync(() => setMounted(false));
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [ref, show, mounted]);
  return mounted;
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
  const mounted = useFadePresence(ref, show);
  if (!mounted) return null;
  return (
    <span ref={ref} className={className}>
      {show ? children : kept}
    </span>
  );
}

/** The same rows, whatever their order: a reorder keeps it, an insert or a removal changes it. */
export function rowSet(ids: readonly string[]): string {
  return [...ids].sort().join("\n");
}

// The glide each row is running, so a reorder mid-glide starts the next from where it is.
const glides = new WeakMap<Element, Animation>();

/** A row that is no longer gliding over its neighbours: back among them, with no cover. */
function settle(li: HTMLElement): void {
  li.style.removeProperty("z-index");
  li.style.removeProperty("background-color");
  li.style.removeProperty("transition");
}

/**
 * A session list whose rows glide on the compositor when only their order changes (a conversation
 * that just ran rises to the top): the rows are measured before the commit and after it, and each
 * moved row slides from its old place to its new one on spatial.default (FLIP on the Web
 * Animations API). The kit's MotionList still fades rows in and out and closes the gap around
 * them; its rows take `layoutDependency={rowSet(order)}` so it sits out a pure reorder. A send
 * keeps the main thread busy for a few frames (the new message lays out), and a glide driven
 * from the main thread stood still through them and then landed at once; this one does not wait
 * for the main thread. Under reduced motion nothing travels: a moved row fades in where it lands
 * on effects.fast.
 */
export class GlidingRows extends Component<{ order: readonly string[]; children: ReactNode }> {
  private list = createRef<HTMLUListElement>();

  private rows(): [string, HTMLElement][] {
    const out: [string, HTMLElement][] = [];
    for (const li of Array.from(this.list.current?.children ?? [])) {
      const id = li.querySelector("[data-session-id]")?.getAttribute("data-session-id");
      if (id && li instanceof HTMLElement) out.push([id, li]);
    }
    return out;
  }

  override getSnapshotBeforeUpdate(prev: { order: readonly string[] }): Map<string, number> | null {
    const next = this.props.order;
    if (prev.order.join("\n") === next.join("\n") || rowSet(prev.order) !== rowSet(next)) {
      return null;
    }
    // Where each row shows now, a running glide included; then the glides stop, so the new
    // ones start from there.
    const rows = this.rows();
    const tops = new Map(rows.map(([id, li]) => [id, li.getBoundingClientRect().top]));
    for (const [, li] of rows) {
      glides.get(li)?.cancel();
      settle(li);
    }
    return tops;
  }

  override componentDidUpdate(
    _prev: unknown,
    _state: unknown,
    tops: Map<string, number> | null,
  ): void {
    if (!tops) return;
    const reduce = reducedMotion();
    const spring = reduce ? "effects-fast" : "spatial-default";
    const timing = {
      duration: tokenMs(`--duration-spring-${spring}`),
      easing: tokenEase(`--ease-spring-${spring}`),
    };
    if (!timing.duration) return;
    const moves: [HTMLElement, number][] = [];
    for (const [id, li] of this.rows()) {
      const from = tops.get(id);
      if (from === undefined || typeof li.animate !== "function") continue;
      const dy = from - li.getBoundingClientRect().top;
      if (Math.abs(dy) >= 0.5) moves.push([li, dy]);
    }
    // The row that travels furthest (the one that jumped places) crosses its neighbours: it is
    // drawn over them while it glides, on a cover in the sidebar's own colour, as its hover and
    // current fills are washes the text beneath would show through. Over the desktop window's
    // material the sidebar is clear, and `--sidebar-cover` is the material's tint made solid. The
    // list is a stacking context of its own, so the row stays under the sidebar's stuck heads.
    const furthest = Math.max(0, ...moves.map(([, dy]) => Math.abs(dy)));
    for (const [li, dy] of moves) {
      const glide = li.animate(
        reduce ? { opacity: [0, 1] } : { transform: [`translateY(${dy}px)`, "none"] },
        timing,
      );
      glides.set(li, glide);
      if (reduce || Math.abs(dy) < furthest) continue;
      li.style.zIndex = layer("raised");
      li.style.backgroundColor = "var(--sidebar-cover, var(--sidebar))";
      // At once: the kit's fade between a row's fills would last half the glide.
      li.style.transition = "none";
      const lower = () => {
        if (glides.get(li) === glide) settle(li);
      };
      glide.finished.then(lower, lower);
    }
  }

  override render() {
    return (
      <SidebarMenu ref={this.list} compact className="relative isolate">
        {this.props.children}
      </SidebarMenu>
    );
  }
}
