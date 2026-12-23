/**
 * What keeps a sidebar of many long lists light.
 *
 * A long list opens in one click without holding a frame: its rows take their places at once, a few
 * of them drawn, and the others are drawn a few per frame from the top. A row that waits keeps a
 * line of its own height, so nothing moves as it is drawn, and it is drawn without the fade a new
 * row has: its place was already there.
 *
 * Folding it back is the same the other way: more than a few rows leave at once, without a fade.
 *
 * And a list out of view costs a frame nothing: the browser skips its rows (`content-visibility`)
 * and keeps the height they would have, which is known, every row being one line. Its rows change
 * without motion, or a list that changed out of view would still be moving when a jump brings it
 * into view. The group's own row stays outside: it sticks, and sticky-heads.tsx measures it on
 * every scroll.
 */
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import { MotionList, SidebarMenuItem } from "@prismshadow/penguin-kit";

import { GlidingRows } from "./list-motion";

/** How many rows one change draws at once: more than an ordinary insert or a list's first page. */
const AT_ONCE = 12;
/** How many waiting rows a frame draws. */
const PER_FRAME = 4;

/** For a list that does not glide. */
const NO_ORDER: readonly string[] = [];

/** The rows that wait to be drawn, first come first, across every list. */
const waiting = new Set<() => void>();
let frame = 0;

function drawSome() {
  frame = 0;
  let left = PER_FRAME;
  for (const draw of waiting) {
    if (left-- === 0) break;
    waiting.delete(draw);
    draw();
  }
  if (waiting.size > 0) frame = requestAnimationFrame(drawSome);
}

function wait(draw: () => void): () => void {
  waiting.add(draw);
  if (frame === 0) frame = requestAnimationFrame(drawSome);
  return () => {
    waiting.delete(draw);
  };
}

/** What is left of a list's `AT_ONCE` in the render under way; the rows mounting in it draw on it. */
const Allowance = createContext<{ left: number } | null>(null);

/**
 * One list's rows, `order` being their keys: skipped while out of view, drawn over some frames for
 * the rows that ask `useDrawn`. A row fades in where it lands, fades out as it leaves, and glides
 * when the order changes (a conversation that just ran rises to the top): `GlidingRows` moves the
 * rows on a pure reorder, the `MotionList` on an insert or a removal. `instant` does all of it
 * without motion.
 */
export function GradualRows({
  order,
  instant,
  children,
}: {
  order: readonly string[];
  instant: boolean;
  children: ReactNode;
}) {
  const allowance = useRef({ left: AT_ONCE });
  // Every render of the list is a change of its own. The rows it mounts render after this.
  allowance.current.left = AT_ONCE;
  const before = useRef(order.length);
  // Many rows fading at once would hang over the lists that close up under them.
  const manyLeave = before.current - order.length > AT_ONCE;
  const manyCome = order.length - before.current > AT_ONCE;
  useEffect(() => {
    before.current = order.length;
  }, [order.length]);
  const box = useRef<HTMLDivElement>(null);
  const skipped = useRef(false);
  useEffect(() => {
    const list = box.current!;
    const note = (e: Event) => {
      skipped.current = (e as ContentVisibilityAutoStateChangeEvent).skipped;
    };
    list.addEventListener("contentvisibilityautostatechange", note);
    return () => list.removeEventListener("contentvisibilityautostatechange", note);
  }, []);
  const still = instant || skipped.current;
  return (
    <div
      ref={box}
      data-session-rows
      // The rows and the half unit between two of them. Not an intrinsic size:
      // Chromium does not lay a skipped box out again when only that changes, so a list that grew
      // out of view would push the ones below it on the way back into view.
      style={{
        minBlockSize: `calc(var(--sidebar-row) * ${order.length} + var(--spacing) * ${(order.length - 1) / 2})`,
      }}
      // The margin leaves room for a focused row's ring.
      className="[content-visibility:auto] [overflow-clip-margin:--spacing(1)]"
    >
      <Allowance.Provider value={allowance.current}>
        <GlidingRows order={still ? NO_ORDER : order} push={!manyLeave && !manyCome}>
          <MotionList animate={!still && !manyLeave}>{children}</MotionList>
        </GlidingRows>
      </Allowance.Provider>
    </div>
  );
}

/**
 * Whether this row is drawn yet, and whether it had to wait: a row that waited takes a place the
 * list already shows, so it does not fade in.
 */
export function useDrawn(): { drawn: boolean; waited: boolean } {
  const allowance = useContext(Allowance);
  const [waited] = useState(() => allowance !== null && allowance.left-- <= 0);
  const [drawn, setDrawn] = useState(!waited);
  useEffect(() => (drawn ? undefined : wait(() => setDrawn(true))), [drawn]);
  return { drawn, waited };
}

/** The place of a row that is not drawn yet: a compact row's height. */
export function WaitingRow({ ref }: { ref?: Ref<HTMLLIElement> | undefined }) {
  return <SidebarMenuItem ref={ref} aria-hidden data-row-waiting className="h-(--sidebar-row)" />;
}
