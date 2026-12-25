/**
 * A long reply still being written, shown again, is drawn in part: the blocks on the screen and a
 * little more. A spacer has the room of the others, and they are drawn once they are needed.
 *
 * - The room is what the blocks had when the conversation was left (`ReplyRooms`). A block that is
 *   new, or stands in another width or type, is estimated from the ones that are known.
 * - Blocks are drawn as the reader comes within a screen of them, one step a frame, as many as the
 *   last steps say fit in `STEP_MS`. After a jump, or on a quick drag of the scrollbar, the frame
 *   draws the blocks on the screen instead, all of them.
 * - A screen reader finds a button in the spacer that draws the rest. Where the app knows that one is
 *   in use (the desktop shell says so), nothing is left out.
 * - What needs the whole text gets it: find, a jump to a prompt, print and a copy that reaches over a
 *   spacer before they go on; select all, whose rest joins the selection in steps. The steps begin
 *   as Ctrl or Command goes down. A finished reply is drawn whole as soon as the page rests.
 * - The browser's own find gets the left out text, unseen in the spacer, without the marks
 *   of Markdown, which are not there either once it is drawn. A hit in it draws the rest, and the
 *   browser goes to the line.
 * - What is drawn takes its true room from the spacer it stood in for, before the frame is painted:
 *   the text after it stays where it is, and so does the scrollbar.
 */
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import { Button, type MarkdownOptions } from "@prismshadow/penguin-kit";
import { FindRevealContext, S, useAssistiveTechnology } from "@prismshadow/penguin-web/internal";
import {
  SPACER,
  guessRoom,
  roomsFrom,
  roomsInGap,
  splitGap,
  topsOf,
  type Gap,
} from "./reply-rooms";
import { scrollToFraction } from "./stream-follow";
import { transcriptViewport } from "./transcript-rows";

type LeftOut = NonNullable<MarkdownOptions["leftOut"]>;
type Blocks = Parameters<LeftOut>[0];

/** How the transcript around a reply follows its end. */
export interface TranscriptFollowing {
  isFollowing: () => boolean;
  /** A menu is open on the text: it hangs off a point in it. */
  isHeld: () => boolean;
  /** The view was moved to keep the text on the screen still: that was not the reader. */
  placed: () => void;
}

/** What a reply measured when its conversation was left. */
export interface ReplyRooms {
  look: string;
  /** By block: from its top to the next one's. None where it was not known. */
  rooms: (number | undefined)[];
  /** By block: its elements at the top level. */
  roots: number[];
  /** Where the top of the screen was, down from the reply's own (px). */
  top: number;
}

const VIEWPORT = '[data-slot="message-scroller-viewport"]';
/** Screens drawn above the end, or around the place a reader left. */
const OPENING = 1.25;
/** What a step may take, its style and layout included, and the characters it starts with. */
const STEP_MS = 4;
/** The same where somebody is waiting for the whole text, and the fewest characters it draws then. */
const WAITED_STEP_MS = 8;
const WAITED_CHARS = 600;
const STEP_CHARS = 400;
/** How long after a move of more than half a screen nothing is drawn ahead. */
const RUSH_MS = 100;
/** How long Ctrl or Command going down asks for the rest: it can be meant for something else. */
const KEY_MS = 1000;
/** What takes the text of a selection out of the page. */
const READS = ["copy", "cut", "dragstart", "contextmenu"] as const;
/** Raised on a reply by what is about to read its whole text from the page. */
export const REPLY_READ = "penguin:reply-read";
/** The marks of Markdown that are not in the text once it is drawn, a link's address among them. */
const MARKS = /^#{1,6} |^\|[-:| ]+\|$|\]\([^()\s]*\)|[*`]+|~~|[[|]/gm;
/** How often it is asked whether the menu that holds the view has closed. */
const HELD_MS = 250;
/** How long after its last move the view is at rest. */
const REST_FRAMES_MS = 50;
/** How long a finished reply waits before the rest of it is drawn unasked. */
const REST_MS = 2000;

const lookOf = (host: HTMLElement) => {
  const { fontFamily, fontSize, lineHeight } = getComputedStyle(host);
  return [host.clientWidth, fontSize, lineHeight, fontFamily].join("|");
};

const isTyping = (at: Node) =>
  at instanceof HTMLElement && (at.isContentEditable || at.matches("input, textarea, select"));

/**
 * The browser holds the first text that was on the screen when the view last moved. Blocks drawn
 * above that since, on the screen, are over the line it holds: one of them that grows, for a
 * picture that has loaded, would push out the line the reader is at. A move has it choose again.
 */
function chooseAnchorAgain(scroller: Element): void {
  const { scrollTop } = scroller;
  if (scrollTop < 1) return;
  scroller.scrollTop = scrollTop - 1;
  scroller.scrollTop = scrollTop;
}

/** Text that only the browser's find sees. React knows neither the value nor the event. */
function FoundText({ text, onFound }: { text: string; onFound: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const found = useRef(onFound);
  found.current = onFound;
  useLayoutEffect(() => {
    const el = ref.current!;
    const onMatch = () => found.current();
    el.setAttribute("hidden", "until-found");
    el.addEventListener("beforematch", onMatch);
    return () => el.removeEventListener("beforematch", onMatch);
  }, []);
  return (
    <div ref={ref} data-reply-left-out="" className="absolute inset-x-0 top-0">
      {useMemo(() => text.replace(MARKS, ""), [text])}
    </div>
  );
}

export function useReplyParts({
  host,
  text,
  opening: there,
  streaming,
  following,
  left,
  leave,
}: {
  host: RefObject<HTMLElement | null>;
  text: string;
  /** Whether the reply was there already and may be drawn in part. */
  opening: boolean;
  streaming: boolean;
  following: TranscriptFollowing | null;
  left: ReplyRooms | undefined;
  leave: (rooms: ReplyRooms) => void;
}): Pick<MarkdownOptions, "leftOut" | "blockRoots"> {
  const isRead = useAssistiveTechnology();
  const [opening] = useState(there && !isRead);
  const blockRoots = useRef<number[]>(left?.roots.slice() ?? []);
  const blocksRef = useRef<Blocks>([]);
  const rooms = useRef<(number | undefined)[]>(left?.rooms ?? []);
  /** Null until the blocks are known. */
  const [gaps, setGaps] = useState<readonly Gap[] | null>(opening ? null : []);
  const gapsRef = useRef<readonly Gap[]>([]);
  /** What follows a gap (by itself what follows its spacer), and where it is to stand, down from the reply's top. */
  const holdRef = useRef<{ el?: Element; at: number; gap: Gap }[]>([]);

  const textRef = useRef(text);
  textRef.current = text;
  /** By a block's start: its end, and its guessed room. */
  const guesses = useRef(new Map<number, readonly [number, number]>());
  const guess = useCallback((i: number) => {
    const [start, end] = blocksRef.current[i]!;
    const kept = guesses.current.get(start);
    if (kept?.[0] === end) return kept[1];
    const px = guessRoom(textRef.current.slice(start, end));
    guesses.current.set(start, [end, px]);
    return px;
  }, []);
  const roomOf = useCallback(
    (i: number) => {
      const known = rooms.current[i];
      if (known !== undefined) return known;
      let is = 0;
      let guessed = 0;
      for (let k = Math.max(0, i - 12); k < i + 12; k += 1) {
        const room = rooms.current[k];
        const block = blocksRef.current[k];
        if (room === undefined || block === undefined) continue;
        is += room;
        guessed += guess(k);
      }
      return guess(i) * (guessed > 0 ? is / guessed : 1);
    },
    [guess],
  );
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
    if (following?.isFollowing() === true) {
      for (let px = 0; from > 0 && px < screen * OPENING;) px += roomOf(--from);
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
    if (out[0]?.from === 0) holdRef.current = [{ at: out[0].px, gap: out[0] }];
    return out;
  }, [following, left, roomOf, roomFrom]);

  const drawAllRef = useRef((): void => undefined);
  /** Draws the rest, and goes on reading where the gap began. */
  const showRef = useRef((_gap: Gap): void => undefined);
  const leftOut = useCallback<LeftOut>(
    (blocks) => {
      blocksRef.current = blocks;
      const now = gaps ?? (gapsRef.current.length > 0 ? gapsRef.current : openAt());
      gapsRef.current = now;
      // A definition has made one block of all.
      if (now.some((gap) => gap.to > blocks.length)) return [];
      return now.map((gap, index) => ({
        from: gap.from,
        to: gap.to,
        node: (
          <div
            key={`gap-${gap.from}`}
            // How many elements it stands for: reading-line.ts counts them.
            data-reply-spacer={blocks
              .slice(gap.from, gap.to)
              .reduce((all, _, i) => all + (blockRoots.current[gap.from + i] ?? 1), 0)}
            className="relative"
            style={{ height: gap.px, overflowAnchor: "none" }}
          >
            <FoundText
              text={textRef.current.slice(blocks[gap.from]![0], blocks[gap.to - 1]![1])}
              onFound={() => drawAllRef.current()}
            />
            {/* Out of sight until the keyboard is on it, but always beside the text it goes on from:
                the browser scrolls to where it is before it shows. One of them is enough for Tab, as
                each draws all; a screen reader meets every one on its way through the text. */}
            <Button
              tabIndex={index === 0 ? undefined : -1}
              variant="outline"
              size="sm"
              className={`sr-only focus-visible:not-sr-only ${gap.from === 0 ? "bottom-2" : "top-2"} focus-visible:absolute`}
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

  // What was drawn takes its room from what is left of its gap. The spacer has no margin, and what
  // follows it may: so it is measured by where that stands.
  useLayoutEffect(() => {
    const holds = holdRef.current;
    const el = host.current;
    if (holds.length === 0 || el === null) return;
    holdRef.current = [];
    const spacers = el.querySelectorAll<HTMLElement>(`:scope > ${SPACER}`);
    for (const { el: held, at, gap } of holds) {
      const spacer = spacers[gapsRef.current.indexOf(gap)];
      const after = held ?? spacer?.nextElementSibling;
      if (!spacer || !after?.isConnected) continue;
      const off = after.getBoundingClientRect().top - el.getBoundingClientRect().top - at;
      if (Math.abs(off) < 1 / 64) continue;
      gap.px = Math.max(0, gap.px - off);
      spacer.style.height = `${gap.px}px`;
    }
  });

  /**
   * Draws all but `next`. Where a gap has gone, its rooms can have been wrong by some px: the text
   * that follows it stays on the screen where it is.
   */
  const drawBut = useCallback(
    (next: readonly Gap[], spacer: Element | null | undefined) => {
      const scroller = host.current?.closest(VIEWPORT);
      const after = spacer?.nextElementSibling;
      const was = after?.getBoundingClientRect().top;
      // At the very top the text goes on below: nothing above it is to be held.
      const isAtTop = scroller !== null && scroller !== undefined && scroller.scrollTop <= 0;
      gapsRef.current = next;
      flushSync(() => setGaps(next));
      if (!scroller || isAtTop || !after?.isConnected || was === undefined) return;
      if (was >= scroller.getBoundingClientRect().bottom) return;
      const off = after.getBoundingClientRect().top - was;
      if (Math.abs(off) < 1 / 32) return;
      const content = scroller.firstElementChild as HTMLElement;
      scrollToFraction(scroller, content, Math.max(0, scroller.scrollTop + off));
      following?.placed();
    },
    [host, following],
  );
  const drawAll = useCallback(() => {
    if (gapsRef.current.length === 0) return;
    drawBut([], host.current?.querySelector(`:scope > ${SPACER}`));
  }, [host, drawBut]);

  /** The keyboard goes on with the text that has come after `before`, where its button was. */
  const readOn = useCallback(
    (before: Element | null | undefined) => {
      const first = before ? before.nextElementSibling : host.current?.firstElementChild;
      if (!(first instanceof HTMLElement)) return;
      first.tabIndex = -1;
      first.focus({ preventScroll: true });
    },
    [host],
  );
  drawAllRef.current = drawAll;
  showRef.current = (gap) => {
    const spacers = host.current?.querySelectorAll(`:scope > ${SPACER}`);
    const before = spacers?.[gapsRef.current.indexOf(gap)]?.previousElementSibling;
    drawAll();
    readOn(before);
  };

  const charsRef = useRef(STEP_CHARS);
  /** Somebody has asked for the whole text: a selection over a gap, or until then a key or a menu. */
  const isPicked = useRef(false);
  const askedUntil = useRef(-Infinity);
  const isWaited = useCallback(
    () => isPicked.current || performance.now() < askedUntil.current,
    [],
  );
  /** Blocks were drawn on the screen since the browser was last made to choose. Not even a scroll ends
   * that: it can be this page's own, told of only after more was drawn. */
  const isAnchorOld = useRef(false);
  /** Draws one step: what is missing on the screen, else within `reach` px of it. Whether it drew. */
  const draw = useCallback(
    (reach: number) => {
      const el = host.current;
      const scroller = el?.closest(VIEWPORT);
      const list = gapsRef.current;
      if (!el || !scroller || list.length === 0) return false;
      const began = performance.now();
      const screen = scroller.getBoundingClientRect();
      if (screen.height === 0) return false;
      const spacers = el.querySelectorAll<HTMLElement>(`:scope > ${SPACER}`);
      const boxes = list.map((_, i) => spacers[i]?.getBoundingClientRect());
      // The button the keyboard is on stays: the strip of the gap it stands in is left as it is.
      const strips = list.map((_, i) => {
        const on = document.activeElement;
        return on && spacers[i]?.contains(on) ? on.getBoundingClientRect().height + 16 : 0;
      });
      const near = (px: number) =>
        boxes.findIndex((box, i) => {
          const over = strips[i]! > 0 && px < Infinity ? -strips[i]! : px - 1;
          return box && box.bottom > screen.top - over && box.top < screen.bottom + over;
        });
      let index = near(0);
      const isInView = index >= 0;
      if (!isInView) index = near(reach);
      if (index < 0) return false;
      const [gap, box] = [list[index]!, boxes[index]!];
      let chars = 0;
      const waited = isWaited();
      const most = waited ? Math.max(WAITED_CHARS, charsRef.current) : charsRef.current;
      let { from, to } = gap;
      if (isInView) {
        // All of the screen at once: half of it would leave the other half without its text.
        let y = box.top;
        for (; from < gap.to - 1 && y + roomOf(from) <= screen.top; from += 1) y += roomOf(from);
        for (to = from; to < gap.to && y < screen.bottom; to += 1) y += roomOf(to);
      } else {
        const fits = (i: number) => {
          const [start, end] = blocksRef.current[i]!;
          if (chars > 0 && chars + end - start > most) return false;
          chars += end - start;
          return true;
        };
        if (box.bottom <= screen.top) for (from = to; from > gap.from && fits(from - 1);) from -= 1;
        else for (to = from; to < gap.to && fits(to);) to += 1;
      }
      const { over, under } = splitGap(gap, from, to, roomOf);
      const next = list.flatMap((g) => (g === gap ? [over, under].filter((p) => p !== null) : [g]));
      const after = spacers[index]!.nextElementSibling;
      const { top } = el.getBoundingClientRect();
      const rest = under ?? over;
      holdRef.current = [];
      if (over !== null && under !== null)
        holdRef.current.push({ at: box.top - top + over.px, gap: over });
      if (rest !== null && after !== null)
        holdRef.current.push({ el: after, at: after.getBoundingClientRect().top - top, gap: rest });
      const isOnButton = spacers[index]!.contains(document.activeElement);
      const before = spacers[index]!.previousElementSibling;
      drawBut(next, spacers[index]);
      // Its button went with the text drawn there.
      if (isOnButton && document.activeElement === document.body) readOn(before);
      if (isInView) {
        isAnchorOld.current = true;
        return true;
      }
      const took = performance.now() - began;
      charsRef.current = Math.min(
        waited ? 6000 : 2000,
        Math.max(100, (chars * (waited ? WAITED_STEP_MS : STEP_MS)) / Math.max(1, took)),
      );
      return true;
    },
    [host, roomOf, drawBut, readOn, isWaited],
  );

  const partly = opening && (gaps === null || gaps.length > 0);
  // The first frame: the rooms, or the height of the screen, may have been wrong, and the transcript
  // is put in its place by an observer of its own. One made in the frame's callback runs after that.
  useLayoutEffect(() => {
    if (!opening) return;
    let laidOut: ResizeObserver | undefined;
    const frame = requestAnimationFrame(() => {
      if (host.current === null) return;
      laidOut = new ResizeObserver(() => {
        laidOut?.disconnect();
        for (let i = 0; i < 4 && draw(0); i += 1);
      });
      laidOut.observe(host.current);
    });
    return () => {
      cancelAnimationFrame(frame);
      laidOut?.disconnect();
    };
  }, [opening, host, draw]);

  // The reader comes towards what is missing.
  useEffect(() => {
    const scroller = host.current?.closest(VIEWPORT);
    if (!partly || !scroller) return;
    let frame = 0;
    let top = scroller.scrollTop;
    let later: ReturnType<typeof setTimeout> | undefined;
    let rushed = -Infinity;
    let moved = -Infinity;
    /** Home was pressed: rooms that turn out taller on the way must not end it short of the top. */
    let isGoingHome = false;
    const letGo = () => {
      isGoingHome = false;
    };
    const step = (now: number) => {
      frame = 0;
      if (following?.isHeld() === true) {
        clearTimeout(later);
        later = setTimeout(look, HELD_MS);
        return;
      }
      if (isAnchorOld.current && now - moved > REST_FRAMES_MS) {
        isAnchorOld.current = false;
        chooseAnchorAgain(scroller);
      }
      const isRushing = now - rushed < RUSH_MS;
      const reach = isWaited()
        ? Infinity
        : isRushing || following?.isFollowing() === true
          ? 0
          : scroller.clientHeight;
      // Rooms that were taken for taller than they are leave a strip: it is filled in the same frame.
      const isDrawn = draw(reach);
      for (let i = 0; isDrawn && i < 3 && draw(0); i += 1);
      if (isGoingHome && scroller.scrollTop < scroller.clientHeight / 2) {
        // Once it has come to rest.
        if (now - moved < RUSH_MS) look();
        else {
          letGo();
          scroller.scrollTop = 0;
        }
      }
      if (isDrawn || isRushing || isAnchorOld.current) look();
    };
    // From a scroll or a resize this still runs before the frame is painted.
    const look = () => {
      if (frame === 0) frame = requestAnimationFrame(step);
    };
    const onScroll = () => {
      if (Math.abs(scroller.scrollTop - top) > scroller.clientHeight / 2)
        rushed = performance.now();
      top = scroller.scrollTop;
      moved = performance.now();
      look();
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    scroller.addEventListener("focusout", look);
    for (const type of ["wheel", "pointerdown", "touchstart"])
      scroller.addEventListener(type, letGo, { passive: true });
    // Asked of the range: the selection leaves out what has no text to see at its ends.
    const reachesOver = () => {
      const picked = document.getSelection();
      if (picked === null || picked.isCollapsed || picked.rangeCount === 0) return false;
      const range = picked.getRangeAt(0);
      const spacers = host.current?.querySelectorAll(`:scope > ${SPACER}`) ?? [];
      return [...spacers].some((spacer) => range.intersectsNode(spacer));
    };
    const ask = () => {
      askedUntil.current = performance.now() + KEY_MS;
      look();
    };
    // These take the selection's text as it stands when this returns, the menu's items included.
    const onRead = () => {
      if (reachesOver()) drawAll();
    };
    // Select all, find, copy and print begin with the first two, the menu opens with the others.
    const onKey = ({ key, shiftKey, target }: KeyboardEvent) => {
      isGoingHome =
        key === "Home" && target instanceof Node && scroller.contains(target) && !isTyping(target);
      if (key === "Meta" || key === "Control") ask();
      else if (key === "ContextMenu" || (shiftKey && key === "F10")) onRead();
    };
    // The selection shows at once on what is drawn, and takes in the rest as it comes.
    const onPicked = () => {
      isPicked.current = reachesOver();
      if (isPicked.current) look();
    };
    const reply = host.current;
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("selectionchange", onPicked);
    for (const type of READS) window.addEventListener(type, onRead, true);
    reply?.addEventListener(REPLY_READ, drawAll);
    const sized = new ResizeObserver(look);
    sized.observe(scroller);
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      scroller.removeEventListener("focusout", look);
      for (const type of ["wheel", "pointerdown", "touchstart"])
        scroller.removeEventListener(type, letGo);
      sized.disconnect();
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("selectionchange", onPicked);
      for (const type of READS) window.removeEventListener(type, onRead, true);
      reply?.removeEventListener(REPLY_READ, drawAll);
      cancelAnimationFrame(frame);
      clearTimeout(later);
    };
  }, [partly, host, following, draw, drawAll, isWaited]);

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
    window.addEventListener("beforeprint", drawAll);
    scroller.addEventListener("penguin:outline-jump", drawAll, true);
    return () => {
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
      const tops = topsOf(el, blockRoots.current, gapsRef.current);
      if (tops === null) return;
      const { rooms: known, refused } = roomsFrom(tops, box.height);
      if (refused > 0) console.warn(`[reply] ${refused} of ${tops.length} heights not kept`);
      const now = lookOf(el);
      const kept = now === lookRef.current ? rooms.current : [];
      for (const gap of gapsRef.current) {
        // With the margin of what follows it, which the spacer's own height has not.
        const over = tops[gap.from];
        const px = over === undefined ? gap.px : (tops[gap.to] ?? box.height) - over;
        roomsInGap({ ...gap, px }, kept, guess).forEach((room, i) => {
          known[gap.from + i] = room;
        });
      }
      leaveRef.current({
        look: now,
        roots: blockRoots.current.slice(),
        rooms: known.map((room, i) => room ?? kept[i]),
        top: scroller.getBoundingClientRect().top - box.top,
      });
    };
  }, [host, guess]);

  return { leftOut: partly ? leftOut : undefined, blockRoots };
}
