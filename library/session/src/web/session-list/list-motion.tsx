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
import { layer } from "@prismshadow/penguin-kit/themes";

import { glideGroups, groupsWillMove } from "./gliding-groups";
import { makeWay, meets } from "./make-way";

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

/**
 * The rows that pass others on their way from where they show, `tops`, to the order `after`. The
 * most rows that keep their order among themselves never meet, however far each travels; every
 * other one crosses some. A change in mid-glide can find two that lie over each other already
 * (less than `apart` between them) and only part from here: the later one counts too.
 */
export function crossingRows(
  tops: ReadonlyMap<string, number>,
  after: readonly string[],
  apart = 0,
): Set<string> {
  const before = [...tops].sort(([, a], [, b]) => a - b).map(([id]) => id);
  const was = new Map(before.map((id, at) => [id, at]));
  const rows = after.filter((id) => was.has(id));
  // The longest run of rising former places: `ends[n]` closes the best run of n + 1 rows so far.
  const ends: string[] = [];
  const previous = new Map<string, string | undefined>();
  for (const id of rows) {
    const found = ends.findIndex((end) => was.get(end)! > was.get(id)!);
    const n = found < 0 ? ends.length : found;
    previous.set(id, ends[n - 1]);
    ends[n] = id;
  }
  const crossing = new Set(rows);
  for (let id = ends.at(-1); id !== undefined; id = previous.get(id)) crossing.delete(id);
  const others = rows.filter((id) => !crossing.has(id));
  for (const [i, id] of others.entries())
    if (i > 0 && tops.get(id)! - tops.get(others[i - 1]!)! < apart) crossing.add(id);
  return crossing;
}

/**
 * Whether a row on its way passes a place where another has just come in. The one that makes room
 * starts from that place itself, and only leaves it.
 */
export function passesOver(from: number, to: number, place: number): boolean {
  return Math.abs(from - place) > 2 && (from - place) * (to - place) < 0;
}

// The glide each row is running, so a reorder mid-glide starts the next from where it is.
const glides = new WeakMap<Element, Animation>();
// What makes way for the rows that glide over it, while they do.
const parting = new WeakMap<Element, Animation[]>();

/**
 * A row that passes others is drawn over them until `glide` ends, and their words make way for it
 * (make-way.ts). Where two such rows meet, the later one is on top. The list is a stacking context
 * of its own, so they stay under the sidebar's stuck heads.
 */
function raise(li: HTMLElement, glide: Animation): void {
  li.style.zIndex = layer("raised");
  const lower = () => {
    if (glides.get(li) === glide) li.style.removeProperty("z-index");
  };
  glide.finished.then(lower, lower);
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
 *
 * `push` says that a row that comes or goes glides what stands under the list as well
 * (gliding-groups.ts): not while the list fills, and not for many rows at once. Nothing glides for
 * a change of a `still` list (out of view), and the next change that shows starts from its order.
 */
interface GlidingRowsProps {
  order: readonly string[];
  still: boolean;
  push: boolean;
  children: ReactNode;
}
/** Where the rows showed before the commit, and whether some came or went. */
interface Before {
  tops: Map<string, number>;
  changed: boolean;
}

export class GlidingRows extends Component<GlidingRowsProps> {
  private list = createRef<HTMLUListElement>();

  /** The rows by id, each with where it shows. */
  private rows(): [string, HTMLElement, number][] {
    const out: [string, HTMLElement, number][] = [];
    for (const li of Array.from(this.list.current?.children ?? [])) {
      const id = li.querySelector("[data-session-id]")?.getAttribute("data-session-id");
      if (id && li instanceof HTMLElement) out.push([id, li, li.getBoundingClientRect().top]);
    }
    return out;
  }

  override getSnapshotBeforeUpdate(prev: GlidingRowsProps): Before | null {
    const next = this.props.order;
    if (this.props.still || prev.order.join("\n") === next.join("\n")) return null;
    const changed = rowSet(prev.order) !== rowSet(next);
    if (changed && (!this.props.push || prev.order.length === 0 || next.length === 0)) return null;
    if (changed && this.list.current) groupsWillMove(this.list.current);
    // Where each row shows now, a running glide included; then the glides stop, so the new
    // ones start from there.
    const rows = this.rows();
    for (const [, li] of rows) {
      glides.get(li)?.cancel();
      parting.get(li)?.forEach((fade) => fade.cancel());
      li.style.removeProperty("z-index");
    }
    return { tops: new Map(rows.map(([id, , top]) => [id, top])), changed };
  }

  override componentDidUpdate(_prev: unknown, _state: unknown, before: Before | null): void {
    if (!before) return;
    const { tops, changed } = before;
    const root = document.documentElement;
    const reduce = prefersReducedMotion(root);
    const timing = timingOf(root, reduce ? "effects-fast" : "spatial-default");
    // Before the rows are measured: a folder that glides takes its rows along.
    glideGroups(reduce || !timing.duration ? null : timing);
    if (!timing.duration) return;
    const list = this.list.current!;
    // By the layout: the MotionList has moves of its own under way.
    const start = list.getBoundingClientRect().top;
    const rows = this.rows().map(([id, li, top]) => {
      const to = start + li.offsetTop;
      return { id, li, top, was: tops.get(id), from: tops.get(id) ?? to, to };
    });
    // Two rows that touch by a few pixels only do not reach each other's names.
    const height = rows[0]?.li.offsetHeight ?? 0;
    const crossing = crossingRows(tops, this.props.order, height * 0.75);
    const came = rows.filter(({ was }) => was === undefined);
    for (const { id, was, to } of rows)
      if (was !== undefined && came.some((other) => passesOver(was, to, other.to)))
        crossing.add(id);

    const over = rows.flatMap((row, at) => (crossing.has(row.id) ? [{ ...row, at }] : []));
    const fades: [HTMLElement, () => Animation[]][] = [];
    const view = list.closest('[data-slot="sidebar-content"]')?.getBoundingClientRect();
    for (const [i, row] of reduce ? [] : rows.entries()) {
      if (typeof row.li.animate !== "function") continue;
      const [first, last] = [Math.min(row.from, row.to), Math.max(row.from, row.to) + height];
      if (view && (last < view.top || first > view.bottom)) continue;
      const passes = over
        .filter(({ at }) => at > i || !crossing.has(row.id))
        .map(({ from, to }) => ({ from: row.from - from, to: row.to - to }))
        .filter((pass) => meets(pass, height));
      if (passes.length > 0) fades.push([row.li, makeWay(row.li, passes, height, timing, changed)]);
    }
    for (const [li, part] of fades) parting.set(li, part());

    for (const { id, li, top, was } of rows) {
      if (was === undefined || typeof li.animate !== "function") continue;
      const dy = was - top;
      // Where rows come or go the MotionList moves them all; here they are only drawn over others.
      if (changed ? reduce || !crossing.has(id) : Math.abs(dy) < 0.5 && !crossing.has(id)) continue;
      const glide = li.animate(
        changed
          ? null
          : reduce
            ? { opacity: [0, 1] }
            : { transform: [`translateY(${dy}px)`, "none"] },
        timing,
      );
      glides.set(li, glide);
      if (!reduce && crossing.has(id)) raise(li, glide);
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
