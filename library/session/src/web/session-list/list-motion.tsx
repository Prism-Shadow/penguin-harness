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
import {
  SidebarMenu,
  cn,
  fadeIn,
  fadeOut,
  prefersReducedMotion,
  timingOf,
} from "@prismshadow/penguin-kit";
import { layer } from "@prismshadow/penguin-ui";

function fade(el: HTMLElement, out: boolean): Animation | undefined {
  if (typeof el.animate !== "function") return undefined;
  return out ? fadeOut(el) : fadeIn(el);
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
// What makes way for the row that glides over it, while it does.
const parting = new WeakMap<Element, Animation[]>();

const SAMPLES = 64;
const progressOf = new Map<string, number[]>();

/** How far a glide of this timing has come at each of `SAMPLES` even steps, from 0 to 1. */
function progress(timing: KeyframeAnimationOptions): number[] {
  const key = `${timing.duration} ${timing.easing}`;
  let steps = progressOf.get(key);
  if (!steps) {
    const probe = new Animation(new KeyframeEffect(null, null, timing), null);
    steps = Array.from({ length: SAMPLES + 1 }, (_, i) => {
      probe.currentTime = (Number(timing.duration) * i) / SAMPLES;
      return probe.effect?.getComputedTiming().progress ?? 1;
    });
    progressOf.set(key, steps);
  }
  return steps;
}

/** When, as a part of its time, a glide has come as far as `at` (0 to 1). */
function reached(steps: readonly number[], at: number): number {
  const next = steps.findIndex((step) => step >= at);
  if (next <= 0) return next === 0 ? 0 : 1;
  const before = steps[next - 1]!;
  return (next - 1 + (at - before) / (steps[next]! - before)) / (steps.length - 1);
}

/**
 * A row gliding over another: the other's words fade out before the first letters meet and back in
 * once they are past. The rows' fills are washes, and over the desktop window's material or a
 * picture there is no colour to cover the words with. `from` and `to` are how far the two rows'
 * tops lie apart at the start and at the end, `height` is a row's. It reads the page now and
 * returns what starts the fade.
 */
function makeWay(
  li: HTMLElement,
  from: number,
  to: number,
  height: number,
  timing: KeyframeAnimationOptions,
): () => void {
  // Rows side by side don't touch; closer than this, a line of one lies on the other's.
  const near = height * 0.6;
  const shown = (apart: number) =>
    Math.min(1, Math.max(0, (Math.abs(apart) - near) / (height - near)));
  const steps = progress(timing);
  const marks = [height, near, -near, -height]
    .map((apart) => (apart * Math.sign(from) - from) / (to - from))
    .filter((at) => at > 0 && at < 1);
  const points = [
    [0, from],
    ...marks.map((at) => [reached(steps, at), from + (to - from) * at]),
    [1, to],
  ] as [number, number][];
  // The open conversation keeps its fill: only what is written on it makes way.
  const open = li.querySelector("[data-session-id][data-active]");
  const parts = open
    ? [...Array.from(li.children).filter((el) => el !== open), ...Array.from(open.children)]
    : [li];
  const rest = parts.map((el) => Number(getComputedStyle(el).opacity));
  return () => {
    const fades = parts.map((el, i) =>
      el.animate(
        points.map(([offset, apart]) => ({ offset, opacity: rest[i]! * shown(apart) })),
        { duration: timing.duration! },
      ),
    );
    parting.set(li, fades);
  };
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
      parting.get(li)?.forEach((fade) => fade.cancel());
      li.style.removeProperty("z-index");
    }
    return tops;
  }

  override componentDidUpdate(
    _prev: unknown,
    _state: unknown,
    tops: Map<string, number> | null,
  ): void {
    if (!tops) return;
    const root = document.documentElement;
    const reduce = prefersReducedMotion(root);
    const timing = timingOf(root, reduce ? "effects-fast" : "spatial-default");
    if (!timing.duration) return;
    const moves: { li: HTMLElement; dy: number; top: number; height: number }[] = [];
    for (const [id, li] of this.rows()) {
      const from = tops.get(id);
      if (from === undefined || typeof li.animate !== "function") continue;
      const { top, height } = li.getBoundingClientRect();
      if (Math.abs(from - top) >= 0.5) moves.push({ li, dy: from - top, top, height });
    }
    if (moves.length === 0) return;
    // The row that travels furthest (the one that jumped places; of two that trade places, the one
    // that rises) crosses its neighbours: it is drawn over them while it glides, and their words
    // make way for it. The list is a stacking context of its own, so the row stays under the
    // sidebar's stuck heads.
    const over = moves.reduce((a, b) => {
      const by = Math.abs(b.dy) - Math.abs(a.dy);
      return by > 0.5 || (by > -0.5 && b.dy > a.dy) ? b : a;
    });
    const fades: (() => void)[] = [];
    for (const { li, dy, top, height } of reduce ? [] : moves) {
      const to = top - over.top;
      const from = to + dy - over.dy;
      if (from * to < 0) fades.push(makeWay(li, from, to, height, timing));
    }
    for (const start of fades) start();
    for (const { li, dy } of moves) {
      const glide = li.animate(
        reduce ? { opacity: [0, 1] } : { transform: [`translateY(${dy}px)`, "none"] },
        timing,
      );
      glides.set(li, glide);
      if (reduce || li !== over.li) continue;
      li.style.zIndex = layer("raised");
      const lower = () => {
        if (glides.get(li) === glide) li.style.removeProperty("z-index");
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
