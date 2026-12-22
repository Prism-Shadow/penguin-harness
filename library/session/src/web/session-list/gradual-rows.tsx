/**
 * A long list opens in one click without holding a frame: its rows take their places at once, a few
 * of them drawn, and the others are drawn a few per frame from the top. A row that waits keeps a
 * line of its own height, so nothing moves as it is drawn, and it is drawn without the fade a new
 * row has: its place was already there.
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
import { SidebarMenuItem } from "@prismshadow/penguin-kit";

/** How many rows one change draws at once: more than an ordinary insert or a list's first page. */
const AT_ONCE = 12;
/** How many waiting rows a frame draws. */
const PER_FRAME = 4;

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

/** Around one list's rows, inside which `useDrawn` spreads the drawing. */
export function GradualRows({ children }: { children: ReactNode }) {
  const allowance = useRef({ left: AT_ONCE });
  // Every render of the list is a change of its own. The rows it mounts render after this.
  allowance.current.left = AT_ONCE;
  return <Allowance.Provider value={allowance.current}>{children}</Allowance.Provider>;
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
  return <SidebarMenuItem ref={ref} aria-hidden data-row-waiting className="h-6.5" />;
}
