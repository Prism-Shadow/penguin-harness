/**
 * A long reply still being written, shown again, is drawn in part: the blocks on the screen and a
 * little more. A spacer has the room of the others, and they are drawn once they are needed.
 *
 * - The room is what the blocks had when the conversation was left (`ReplyRooms`). A block that is
 *   new, or stands in another width or type, is estimated from the ones that are known.
 * - A block is drawn when the reader comes within a screen of it, in small steps, or at once where
 *   the screen itself would be empty: a jump, a drag of the scrollbar.
 * - A screen reader finds a button in the spacer that draws the rest. Where the app knows that one is
 *   in use (the desktop shell says so), nothing is left out.
 * - What needs the whole text gets it first: find, a jump to a prompt, select all, a copy that
 *   reaches over a spacer, print. A finished reply is drawn whole as soon as the page rests.
 * - What is drawn takes its true room from the spacer it stood in for, before the frame is painted:
 *   the text after it stays where it is, and so does the scrollbar.
 */
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import { Button, type MarkdownOptions } from "@prismshadow/penguin-kit";
import { FindRevealContext, S, useAssistiveTechnology } from "@prismshadow/penguin-web/internal";
import { transcriptViewport } from "./transcript-rows";

type LeftOut = NonNullable<MarkdownOptions["leftOut"]>;
type Blocks = Parameters<LeftOut>[0];

/** What a reply measured when its conversation was left. */
export interface ReplyRooms {
  look: string;
  /** By block: from its top to the next one's. None where it was not known. */
  rooms: (number | undefined)[];
  /** Where the top of the screen was, down from the reply's own (px). */
  top: number;
}

/** Blocks `from` up to, not including, `to`, with a spacer `px` tall in their place. */
interface Gap {
  from: number;
  to: number;
  px: number;
}

const VIEWPORT = '[data-slot="message-scroller-viewport"]';
const SPACER = "[data-reply-spacer]";
/** Screens drawn above the end, or around the place a reader left. */
const OPENING = 1.25;
/** Characters a step ahead of the reader may have: about 2 ms to parse and build. */
const STEP_CHARS = 400;
/** How long after a move of more than half a screen nothing is drawn ahead. */
const RUSH_MS = 100;
/** How long a finished reply waits before the rest of it is drawn unasked. */
const REST_MS = 2000;

/** About how tall a block is (px), by its length. */
const guess = ([start, end]: readonly [number, number]) => 16 + Math.ceil((end - start) / 72) * 24;

const lookOf = (host: HTMLElement) => {
  const { fontFamily, fontSize, lineHeight } = getComputedStyle(host);
  return [host.clientWidth, fontSize, lineHeight, fontFamily].join("|");
};

export function useReplyParts({
  host,
  opening: there,
  streaming,
  following,
  left,
  leave,
}: {
  host: RefObject<HTMLElement | null>;
  /** Whether the reply was there already and may be drawn in part. */
  opening: boolean;
  streaming: boolean;
  following: (() => boolean) | null;
  left: ReplyRooms | undefined;
  leave: (rooms: ReplyRooms) => void;
}): Pick<MarkdownOptions, "leftOut" | "blockRoots"> {
  const isRead = useAssistiveTechnology();
  const [opening] = useState(there && !isRead);
  const blockRoots = useRef<number[]>([]);
  const blocksRef = useRef<Blocks>([]);
  const rooms = useRef<(number | undefined)[]>(left?.rooms ?? []);
  /** Null until the blocks are known. */
  const [gaps, setGaps] = useState<readonly Gap[] | null>(opening ? null : []);
  const gapsRef = useRef<readonly Gap[]>([]);
  /** The element after a gap, and where it is to stand, down from the reply's top. */
  const holdRef = useRef<{ el: Element | null; at: number; gap: Gap } | null>(null);

  const roomOf = useCallback((i: number) => {
    const known = rooms.current[i];
    if (known !== undefined) return known;
    let is = 0;
    let guessed = 0;
    for (let k = Math.max(0, i - 12); k < i + 12; k += 1) {
      const room = rooms.current[k];
      const block = blocksRef.current[k];
      if (room === undefined || block === undefined) continue;
      is += room;
      guessed += guess(block);
    }
    return guess(blocksRef.current[i]!) * (guessed > 0 ? is / guessed : 1);
  }, []);
  const roomFrom = useCallback(
    (from: number, to: number) => {
      let px = 0;
      for (let i = from; i < to; i += 1) px += roomOf(i);
      return px;
    },
    [roomOf],
  );

  const openAt = useCallback((): readonly Gap[] => {
    const { length } = blocksRef.current;
    const screen = transcriptViewport();
    let from = length;
    let to = length;
    if (following?.() === true) {
      for (let px = 0; from > 0 && px < screen * OPENING; ) px += roomOf(--from);
    } else {
      if (left === undefined) return [];
      from = 0;
      let y = 0;
      while (from < length - 1 && y + roomOf(from) < left.top - screen * (OPENING - 1)) {
        y += roomOf(from);
        from += 1;
      }
      to = from;
      while (to < length && y < left.top + screen * OPENING) y += roomOf(to++);
    }
    const out: Gap[] = [];
    if (from > 1) out.push({ from: 0, to: from, px: roomFrom(0, from) });
    if (to < length - 1) out.push({ from: to, to: length, px: roomFrom(to, length) });
    if (out[0]?.from === 0) holdRef.current = { el: null, at: out[0].px, gap: out[0] };
    return out;
  }, [following, left, roomOf, roomFrom]);

  /** Draws the rest, and goes on reading where the gap began. */
  const showRef = useRef((_gap: Gap): void => undefined);
  const leftOut = useCallback<LeftOut>(
    (blocks) => {
      blocksRef.current = blocks;
      const now = gaps ?? (gapsRef.current.length > 0 ? gapsRef.current : openAt());
      gapsRef.current = now;
      // A definition has made one block of all.
      if (now.some((gap) => gap.to > blocks.length)) return [];
      return now.map((gap) => ({
        from: gap.from,
        to: gap.to,
        node: (
          <div
            key={`gap-${gap.from}`}
            data-reply-spacer=""
            className="relative"
            style={{ height: gap.px, overflowAnchor: "none" }}
          >
            {/* Out of sight until the keyboard is on it, beside the text it goes on from. */}
            <Button
              variant="outline"
              size="sm"
              className={`sr-only focus-visible:not-sr-only focus-visible:absolute ${gap.from === 0 ? "bottom-2" : "top-2"}`}
              onClick={() => showRef.current(gap)}
            >
              {gap.from === 0 ? S.chat.replyShowEarlier : S.chat.replyShowLater}
            </Button>
          </div>
        ),
      }));
    },
    [gaps, openAt],
  );

  // What was drawn takes its room from what is left of its gap.
  useLayoutEffect(() => {
    const hold = holdRef.current;
    const el = host.current;
    if (hold === null || el === null) return;
    holdRef.current = null;
    const index = gapsRef.current.indexOf(hold.gap);
    const spacer = el.querySelectorAll<HTMLElement>(`:scope > ${SPACER}`)[index];
    const after = hold.el ?? spacer?.nextElementSibling;
    if (!spacer || !after?.isConnected) return;
    const off = after.getBoundingClientRect().top - el.getBoundingClientRect().top - hold.at;
    if (Math.abs(off) < 1 / 64) return;
    hold.gap.px = Math.max(0, hold.gap.px - off);
    spacer.style.height = `${hold.gap.px}px`;
  });

  const drawAll = useCallback(() => {
    if (gapsRef.current.length === 0) return;
    gapsRef.current = [];
    flushSync(() => setGaps([]));
  }, []);

  showRef.current = (gap) => {
    const el = host.current;
    const spacer = el?.querySelectorAll(`:scope > ${SPACER}`)[gapsRef.current.indexOf(gap)];
    const before = spacer?.previousElementSibling;
    drawAll();
    const first = before ? before.nextElementSibling : el?.firstElementChild;
    if (!(first instanceof HTMLElement)) return;
    first.tabIndex = -1;
    first.focus({ preventScroll: true });
  };

  /**
   * Draws what is missing on the screen, or a step of what is within `reach` px of it. Answers
   * whether it drew anything.
   */
  const draw = useCallback(
    (reach: number) => {
      const el = host.current;
      const scroller = el?.closest(VIEWPORT);
      const list = gapsRef.current;
      if (!el || !scroller || list.length === 0) return false;
      const screen = scroller.getBoundingClientRect();
      if (screen.height === 0) return false;
      const spacers = el.querySelectorAll<HTMLElement>(`:scope > ${SPACER}`);
      for (const [index, gap] of list.entries()) {
        const box = spacers[index]?.getBoundingClientRect();
        if (box === undefined) return false;
        const near = box.bottom > screen.top - reach && box.top < screen.bottom + reach;
        if (!near) continue;
        const inView = box.bottom > screen.top && box.top < screen.bottom;
        const above = box.bottom <= screen.bottom;
        let { from, to } = gap;
        if (inView) {
          // The screen, and a little on both sides.
          const margin = screen.height / 8;
          let y = box.top;
          while (from < gap.to - 1 && y + roomOf(from) < screen.top - margin) y += roomOf(from++);
          to = from;
          while (to < gap.to && y < screen.bottom + margin) y += roomOf(to++);
        } else {
          let chars = 0;
          const fits = (i: number) => {
            const [start, end] = blocksRef.current[i]!;
            if (chars > 0 && chars + end - start > STEP_CHARS) return false;
            chars += end - start;
            return true;
          };
          if (above) {
            from = to;
            while (from > gap.from && fits(from - 1)) from -= 1;
          } else {
            to = from;
            while (to < gap.to && fits(to)) to += 1;
          }
        }
        const over = from > gap.from ? { from: gap.from, to: from, px: 0 } : null;
        const under = to < gap.to ? { from: to, to: gap.to, px: 0 } : null;
        // Their rooms in the measure this gap has: it may have been put right since.
        const scale = gap.px / Math.max(1, roomFrom(gap.from, gap.to));
        if (over) over.px = roomFrom(over.from, over.to) * scale;
        if (under) under.px = roomFrom(under.from, under.to) * scale;
        const next = [...list.slice(0, index), over, under, ...list.slice(index + 1)].filter(
          (g): g is Gap => g !== null,
        );
        const after = spacers[index]!.nextElementSibling;
        const rest = under ?? over;
        holdRef.current =
          rest !== null && after !== null
            ? {
                el: after,
                at: after.getBoundingClientRect().top - el.getBoundingClientRect().top,
                gap: rest,
              }
            : null;
        gapsRef.current = next;
        flushSync(() => setGaps(next));
        return true;
      }
      return false;
    },
    [host, roomOf, roomFrom],
  );

  const partly = opening && (gaps === null || gaps.length > 0);
  // The reader comes towards what is missing.
  useEffect(() => {
    const scroller = host.current?.closest(VIEWPORT);
    if (!partly || !scroller) return;
    let frame = 0;
    let top = scroller.scrollTop;
    let rushed = 0;
    const ahead = (now: number) => {
      frame = 0;
      // On a drag through the length what is ahead is not where it will stop.
      if (now - rushed < RUSH_MS) frame = requestAnimationFrame(ahead);
      else if (following?.() !== true && draw(scroller.clientHeight))
        frame = requestAnimationFrame(ahead);
    };
    const onScroll = () => {
      // Scroll events come before the frame is painted: the screen is never empty.
      for (let i = 0; i < 3 && draw(0); i += 1);
      if (Math.abs(scroller.scrollTop - top) > scroller.clientHeight / 2)
        rushed = performance.now();
      top = scroller.scrollTop;
      if (frame === 0) frame = requestAnimationFrame(ahead);
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [partly, host, following, draw]);

  // What needs the whole text.
  const finding = useContext(FindRevealContext) || isRead;
  useLayoutEffect(() => {
    if (finding && gapsRef.current.length > 0) {
      gapsRef.current = [];
      setGaps([]);
    }
  }, [finding]);
  useEffect(() => {
    const scroller = host.current?.closest(VIEWPORT);
    if (!partly || !scroller) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "a" || !(event.metaKey || event.ctrlKey)) return;
      const at = event.target as Element | null;
      if (at?.closest?.("input, textarea, [contenteditable]") == null) drawAll();
    };
    const onCopy = () => {
      const picked = document.getSelection();
      const spacers = host.current?.querySelectorAll(`:scope > ${SPACER}`) ?? [];
      if (picked !== null && [...spacers].some((spacer) => picked.containsNode(spacer, true)))
        drawAll();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("copy", onCopy, true);
    window.addEventListener("beforeprint", drawAll);
    scroller.addEventListener("penguin:outline-jump", drawAll, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("copy", onCopy, true);
      window.removeEventListener("beforeprint", drawAll);
      scroller.removeEventListener("penguin:outline-jump", drawAll, true);
    };
  }, [partly, host, drawAll]);

  // Finished, and the page rests.
  useEffect(() => {
    if (!partly || streaming || typeof requestIdleCallback !== "function") return;
    let idle = 0;
    const step = () => {
      idle = requestIdleCallback((deadline) => {
        if (deadline.timeRemaining() < 8 || draw(Infinity)) step();
      });
    };
    const timer = setTimeout(step, REST_MS);
    return () => {
      clearTimeout(timer);
      cancelIdleCallback(idle);
    };
  }, [partly, streaming, draw]);

  // Its rooms are kept for the next time.
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  const lookRef = useRef(left?.look);
  useLayoutEffect(() => {
    const el = host.current;
    if (el === null) return;
    // Another width or type than it was left in: the rooms are only a measure for one another.
    const look = lookOf(el);
    if (lookRef.current !== undefined && lookRef.current !== look) rooms.current = [];
    lookRef.current = look;
    return () => {
      const scroller = el.closest(VIEWPORT);
      const box = el.getBoundingClientRect();
      if (!scroller || box.height === 0) return;
      const known = measure(el, blockRoots.current, gapsRef.current);
      if (known === null) return;
      const now = lookOf(el);
      const kept = now === lookRef.current ? rooms.current : [];
      leaveRef.current({
        look: now,
        rooms: known.map((room, i) => room ?? kept[i]),
        top: scroller.getBoundingClientRect().top - box.top,
      });
    };
  }, [host]);

  return { leftOut: partly ? leftOut : undefined, blockRoots };
}

/** The room of each block that is drawn. Null when the elements can't be told apart. */
function measure(
  host: HTMLElement,
  roots: readonly number[],
  gaps: readonly Gap[],
): (number | undefined)[] | null {
  const tops: (number | undefined)[] = [];
  const out: (number | undefined)[] = [];
  let at = 0;
  for (let i = 0; i < roots.length; ) {
    const gap = gaps.find((g) => g.from === i);
    const el = host.children[at];
    if (el === undefined) return null;
    const isSpacer = el.matches(SPACER);
    if (isSpacer !== (gap !== undefined)) return null;
    tops[i] = el.getBoundingClientRect().top;
    at += gap !== undefined ? 1 : roots[i]!;
    i = gap !== undefined ? gap.to : i + 1;
  }
  // A caret may stand after the last one.
  if (host.children.length - at > 1) return null;
  const inGap = (i: number) => gaps.some((g) => i >= g.from && i < g.to);
  for (let i = 0; i < roots.length - 1; i += 1)
    out[i] = !inGap(i) && tops[i] !== undefined && tops[i + 1] !== undefined ? tops[i + 1]! - tops[i]! : undefined;
  return out;
}
