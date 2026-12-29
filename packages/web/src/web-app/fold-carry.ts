/**
 * Carries what a page shows from where it stood to where it stands, while the sidebar folds.
 *
 * The page takes its final width in the fold's first frame, so a long transcript is laid out once.
 * Whatever that puts somewhere else would jump there: a column, the buttons at a row's end, the
 * second card of a row. `snapshot` reads where every part on screen stands, `carry` compares after
 * the commit and gives each part that stands elsewhere the way back as a `translate`, on the fold's
 * own timing. It starts at the page and stops at every box that is as large as it was, so a part
 * moves with the box it is in and only what moved differently is animated.
 *
 * A box one sees (a border, a fill) whose width changed keeps its old width too, and grows or
 * shrinks to the new one: a message box beside a dock, the cards of a row. So does its height,
 * where its lines wrap to more or fewer. What it holds is laid out with it, so only small boxes do
 * that, and none in a transcript.
 */
import { fitPageHeaders, fitPromptInputDetails } from "@prismshadow/penguin-kit";
import { panelMinWidth } from "@prismshadow/penguin-library-session/web/dock/use-panel-width";
import {
  GROWN,
  PLACED,
  SETTLES,
  TALL,
  WORDS,
  compare,
  goingOf,
  ownWay,
  type Going,
} from "./fold-compare";
import type { Fade } from "./fold-copy";
import { run, type Edge, type Path } from "./fold-edge";
import { reform } from "./fold-forms";
import { letGo, regrid } from "./fold-grid";
import { rerow } from "./fold-rows";
import {
  COLUMN,
  DOCK,
  PAGE,
  STILL,
  TITLES,
  TRANSCRIPT,
  besideFind,
  ownText,
  partsOf,
  placeOf,
  roomEnd,
  type Snapshot,
} from "./fold-snapshot";

/** Moves nothing, and only the page can animate it: what has it beside its `translate` is moved by the
 * page as well, not by the compositor. It has to change on the way: one that stays is passed over. */
const byPage = (fold: number) => ({ scrollMarginTop: `${fold}px` });
const LATE_FRAMES = 6;
/** A dock may take its width by measuring the page, once that is laid out. */
const MEASURES = '.pk-dock[data-state="open"]';
/** And a document its table of contents, once the pane it is in has measured itself; and a dock in
 * full screen the place of the app that lies over it (session-app-dock.tsx). */
const MEASURES_LAST = '[data-slot="document-reader"], [data-fullscreen="full"] [aria-owns]';
/** How many boxes deep the ones that keep their old width may stand. */
const ROUNDS = 3;
/** A line comes in when no more than this many px of its room are missing: the last one of a spring
 * takes many frames. */
const LINE_IN = 1;

/** Where a box can be cut between two of its lines: how much of its bottom is cut off then, the
 * least first. */
function lineEnds(el: HTMLElement): number[] {
  const { bottom } = el.getBoundingClientRect();
  // A list in an item is told line by line, not as the one box it is as well.
  const oneLine = 1.5 * parseFloat(getComputedStyle(el).lineHeight);
  const range = document.createRange();
  range.selectNodeContents(el);
  const ends: number[] = [];
  let end = Infinity;
  for (const line of [...range.getClientRects()].sort((a, b) => a.top - b.top)) {
    if (line.width === 0 || line.height > oneLine) continue;
    if (line.top > end - 0.3 * line.height) {
      ends.unshift(bottom - (end + line.top) / 2);
      end = line.bottom;
    } else end = end === Infinity ? line.bottom : Math.max(end, line.bottom);
  }
  return ends;
}

/** How many columns a table shows. */
const columnsOf = (table: HTMLTableElement) =>
  [...(table.rows[0]?.cells ?? [])].filter((cell) => cell.getClientRects().length > 0).length;

/** A part on its way. */
interface Part {
  el: HTMLElement;
  path: Path;
  running: Animation;
}

/** What `carry` has under way. */
export interface Carried {
  /** The card has turned back: every part turns with it, in the page as it is laid out now. */
  turn(edge: Edge): void;
  /** The card has turned back before the page, which is late, was there. Every part goes on, and stays
   * at the end of its way until the page is carried anew: let go of, a dock that comes back would
   * stand in its place at once. */
  hold(): void;
  /** Lets go of every part. */
  end(): void;
}

/**
 * Moves everything in `before` from where it stood to where it stands now, with the card's running
 * fold. Called once the page has its new width, in the same frame.
 */
export function carry(before: Snapshot, edge: Edge): Carried {
  const { to: rest, now } = edge;
  let parts: Part[] = [];
  /** The card's fold as it runs now: it may have turned. */
  let under = edge;
  let held = false;
  // The page draws the edge, and the compositor is a frame ahead of the page. What a dock in full
  // screen shows begins right at the edge: it would slip under it, or leave a strip beside it.
  const besideEdge = [...before.keys()].some((el) => el.matches(GROWN));
  const go = (el: HTMLElement, way: Path["at"], { bends = [], jumps }: Omit<Path, "at"> = {}) => {
    const at = besideEdge ? (fold: number) => ({ ...way(fold), ...byPage(fold) }) : way;
    const path = { at, bends: [...bends, now], jumps };
    const running = run(el, path, under);
    if (held) running.effect!.updateTiming({ fill: "forwards" });
    parts.push({ el, path, running });
  };
  const reaching = new Set<HTMLElement>();
  const grids: HTMLElement[] = [];
  const copies: HTMLElement[] = [];
  const holders: HTMLElement[] = [];
  let goings: Going[] = [];
  /** With other columns than before, which have no room in the old width: such a table is laid out
   * once, with all its cells, and they are moved. */
  const tables = new Set<Element>();
  /** How far off a part is with the edge at `fold`, if it is `off` now. The edge was on its way
   * before the page: turned back, it goes on past where the parts began, and they wait there. */
  const aside = (off: number, fold: number) => off * Math.min(1, (fold - rest) / (now - rest));
  const fadeOn = ({ el, from, to, begin, end }: Fade) => {
    const at = (fold: number) => {
      const left = (fold - rest) / (now - rest);
      const done = Math.min(1, Math.max(0, (begin - left) / (begin - end)));
      return { opacity: from + (to - from) * done };
    };
    const bends = [begin, end].map((left) => rest + (now - rest) * left);
    go(el, at, { bends });
  };
  const slide =
    (x: number, y: number, [ownX, ownY]: readonly [string, string]) =>
    (fold: number) => ({
      translate: `calc(${ownX} + ${aside(x, fold)}px) calc(${ownY} + ${aside(y, fold)}px)`,
    });
  /** Takes along what has come to a transcript since: a paragraph being written, a tool's row, a new
   * turn. It goes with the part before it, at the side of the column it stands at. */
  const join = (els: Iterable<HTMLElement>) => {
    const ways: { el: HTMLElement; x: number; y: number }[] = [];
    const visit = (el: HTMLElement, going: Going) => {
      const { parts, column, start, end } = going;
      const { left, right, width, height } = el.getBoundingClientRect();
      if (width === 0 || height === 0) return;
      const inside = [...partsOf(el)];
      const whole = left - column.left < 1 && column.right - right < 1;
      if (inside.length > 0 && !ownText(el))
        if (height > innerHeight * TALL || (whole && Math.abs(start - end) >= STILL)) {
          for (const part of inside) visit(part, going);
          return;
        }
      const before = parts.findLast(
        ({ el: part }) =>
          part.isConnected && part.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
      const x = !whole && column.right - right < 1 ? end : start;
      // One that is taller now shows only the lines it had room for: this stands under those.
      const y = before === undefined ? parts[0]!.y : before.y - Math.max(0, before.more ?? 0);
      ways.push({ el, x, y });
    };
    for (const el of els) {
      const going = goings.find(({ transcript }) => transcript.contains(el));
      if (going === undefined) continue;
      // What a part on its way holds goes with it.
      const goes = [...going.parts, ...ways].some((part) => part.el.contains(el));
      if (!goes) visit(el, going);
    }
    for (const { el, x, y } of ways)
      if (Math.abs(x) >= STILL || Math.abs(y) >= STILL) go(el, slide(x, y, ownWay(el)));
    for (const going of goings)
      for (const way of ways) if (going.transcript.contains(way.el)) going.parts.push(way);
  };
  const joins = new MutationObserver((records) =>
    join(
      records
        .flatMap(({ addedNodes }) => [...addedNodes])
        .filter((el): el is HTMLElement => el instanceof HTMLElement && el.isConnected),
    ),
  );
  const apply = (roots: HTMLElement[]) => {
    // Not from the rows' own observers, which have their turn after this: the page, or a dock beside
    // it, has just taken its width.
    for (const root of roots) {
      fitPromptInputDetails(root);
      fitPageHeaders(root);
    }
    const changed = roots.map((root) => regrid(root, before, placeOf, before.columns, before.seen));
    for (const change of changed) {
      grids.push(...change.grids);
      copies.push(...change.copies);
    }
    const cuts = roots.flatMap((root) => {
      const rows = rerow(root, before, placeOf, before.seen);
      grids.push(...rows.grids);
      copies.push(...rows.copies);
      rows.fades.forEach(fadeOn);
      return rows.cuts;
    });
    for (const root of roots.filter((el) => el.matches(PAGE))) {
      const forms = reform(root, before, placeOf, before.forms, before.seen);
      copies.push(...forms.copies);
      holders.push(...forms.holders);
      for (const table of forms.tables) tables.add(table);
      forms.fades.forEach(fadeOn);
    }
    /** What the grids change that moves nothing, once: with the first boxes that keep their width, or
     * after all has been read. */
    const lay = () => {
      for (const { lay, fades } of changed.splice(0)) {
        lay();
        for (const fade of fades) fadeOn(fade);
      }
    };
    // The conversation ends where the dock beside it starts, which goes from where it stood to where
    // it is now, also on its way out for the sidebar. Read before anything is carried.
    const columns = roots
      .flatMap((root) => [...root.querySelectorAll<HTMLElement>(COLUMN)])
      .flatMap((el) => {
        const dock = el.parentElement!.querySelector<HTMLElement>(DOCK);
        const was = dock && before.get(dock);
        return was ? [{ el, over: placeOf(dock).x - was.x }] : [];
      });
    const resized = new Set<HTMLElement>();
    // A transcript stays at its end when its box or its lines change, as its scroller sees to a
    // frame later, and elsewhere on the line being read: what is on screen is compared where it
    // will stand.
    const look = () => {
      before.holdPlace();
      return compare(before, roots, resized, grids, tables);
    };
    let found = look();
    const charts = roots
      .flatMap((root) => [...root.querySelectorAll<HTMLElement>(SETTLES)])
      .map((el) => ({ el, width: `${el.getBoundingClientRect().width}px` }));
    // Columns that come with the new width have no room in the old one: the table has its final
    // width at once, and its box, which clips, opens over it. Not one that goes by its box's width:
    // in the old one it has its old columns again.
    let opening = [...tables].flatMap((table) => {
      const el = table as HTMLTableElement;
      const [was, { width }] = [before.get(el), el.getBoundingClientRect()];
      return was !== undefined && width - was.width >= STILL
        ? [{ el, width: `${width}px`, columns: columnsOf(el) }]
        : [];
    });
    // Again after each round: a box inside may have a width of its own, which has changed too.
    for (let round = 0; found.resizes.length > 0 && round < ROUNDS; round++) {
      const ends = found.resizes.map(({ el }) => {
        const { marginInlineEnd, marginBlockEnd, display } = getComputedStyle(el);
        return { marginInlineEnd, marginBlockEnd, table: display === "table" };
      });
      lay();
      found.resizes.forEach(({ el, was, now }, i) => {
        const { marginInlineEnd, marginBlockEnd, table } = ends[i]!;
        const taller = was.height - now.height;
        const words = el.matches(WORDS);
        // A dock that comes or goes slides whole past the page's end, which cuts it.
        const whole = Math.max(was.width, now.width);
        const slides = el.matches(DOCK) && Math.min(was.width, now.width) < panelMinWidth() - 1;
        // Its place in the layout stays the final one: what the box lacks or has over is margin.
        const at = (fold: number): ReturnType<Path["at"]> => {
          // The fold's spring goes a little past its end, and a size under nothing is no size: the
          // browser would leave it out, and the box would have its final one at once.
          const wider = slides
            ? whole - now.width
            : Math.max(-now.width, aside(was.width - now.width, fold));
          // An item of a row has its final words, which show as far as it has opened.
          if (words) return { clipPath: `inset(-4px ${-wider}px -4px -4px)` };
          const width = `${now.width + wider}px`;
          const across = {
            minWidth: width,
            maxWidth: width,
            marginInlineEnd: `calc(${marginInlineEnd} - ${wider}px)`,
          };
          if (Math.abs(taller) < STILL || table) return across;
          const higher = Math.max(-now.height, aside(taller, fold));
          return {
            ...across,
            height: `${now.height + higher}px`,
            marginBlockEnd: `calc(${marginBlockEnd} - ${higher}px)`,
            overflow: "clip",
          };
        };
        go(el, at);
        resized.add(el);
      });
      opening = opening.filter(({ el, width, columns }) => {
        if (![...resized].some((box) => box.contains(el))) return true;
        if (columnsOf(el) !== columns) return false;
        go(el, () => ({ minWidth: width, maxWidth: width }));
        // It has nothing to scroll to: no bar, and no fade at its end.
        go(el.parentElement!, () => ({ overflow: "clip", maskImage: "none" }));
        return false;
      });
      found = look();
    }
    for (const el of found.spills) go(el, () => ({ overflow: "visible" }));
    // Shown as far as its card, which clips, has closed over it.
    for (const { el, width } of charts)
      if ([...resized].some((box) => box.contains(el)))
        go(el, () => ({ minWidth: width, maxWidth: width, overflow: "visible" }));
    const boxes = found.cutters.map(({ el }) => {
      const { paddingInlineStart, marginInlineStart, marginInlineEnd } = getComputedStyle(el);
      const margins = parseFloat(marginInlineStart) + parseFloat(marginInlineEnd);
      // A dock in full screen has its width inline, which the stylesheet's would not change.
      const wide = el.matches(GROWN) ? el.getBoundingClientRect().width : null;
      return { inset: paddingInlineStart, margin: marginInlineStart, over: `${-margins}px`, wide };
    });
    const own = found.moves.map(({ el, more = 0, round }) => ({
      way: ownWay(el),
      cuts: more >= STILL && round === undefined ? [0, ...lineEnds(el)] : [],
    }));
    const going = goingOf(before, roots, found.moves);
    // All has been read: from here on the page is only written to.
    lay();
    found.moves.forEach(({ el, x, y, more = 0, round }, i) => {
      const { way, cuts } = own[i]!;
      const to = slide(x, y, way);
      // What is taller than before shows as far as what is under it has made room: a ground bit by
      // bit, its lines each as a whole.
      const clip = (lacks: number) => {
        // A square one, like a table's cell, has no corners to keep: what it holds may still be on its
        // way beside it.
        if (round === "0px") return `inset(0 -100vw ${lacks}px)`;
        if (round !== undefined) return `inset(0 0 ${lacks}px round ${round})`;
        const cut = cuts.find((end) => end >= lacks - LINE_IN) ?? cuts.at(-1)!;
        return `inset(-4px -100vw ${cut}px)`;
      };
      const at = (fold: number) => ({
        ...to(fold),
        ...(more >= STILL && { clipPath: clip(aside(more, fold)) }),
      });
      // Turned back, the fold can go on past where this one began.
      const most = Math.max(aside(more, 0), aside(more, 1));
      const jumps = cuts
        .filter((cut) => cut + LINE_IN < most)
        .map((cut) => rest + ((now - rest) * (cut + LINE_IN)) / more);
      go(el, at, { jumps });
    });
    for (const { el, side, foot, round } of cuts) {
      const ways = [foot, side];
      const cut = (way: (typeof ways)[number], fold: number) => {
        const lacks = way === null ? 0 : way[1] + aside(way[0] - way[1], fold);
        return lacks > 0 ? lacks : -4;
      };
      // Where a side comes free, or begins to be covered.
      const bends = ways
        .filter((way) => way !== null && way[0] * way[1] < 0)
        .map((way) => rest + ((now - rest) * way![1]) / (way![1] - way![0]));
      const clipPath = (fold: number) =>
        `inset(-4px ${cut(side, fold)}px ${cut(foot, fold)}px -4px round ${round})`;
      go(el, (fold) => ({ clipPath: clipPath(fold) }), { bends });
    }
    for (const { el, over } of columns)
      if (Math.abs(over) >= STILL)
        go(el, (fold) => ({ clipPath: `inset(-100vh ${aside(over, fold)}px -100vh -100vw)` }));
    // A frame one sees starts at the card's edge all the way, not over the sidebar nor short of it:
    // its box starts where the page does with the sidebar hidden.
    for (const { el, back } of found.drawn)
      go(el, (fold) => ({
        clipPath: `inset(-100vh -100vw -100vh ${Math.abs(back) * fold}px)`,
      }));
    found.cutters.forEach(({ el, back }, i) => {
      const { inset, margin, over, wide } = boxes[i]!;
      if (wide !== null) el.style.minWidth = `${wide + back}px`;
      el.style.setProperty("--fold-inset", inset);
      // A box that runs over its page's gutter goes on doing so.
      el.style.setProperty("--fold-margin", margin);
      el.style.setProperty("--fold-over", over);
      el.style.setProperty("--fold-back", `${back}px`);
      el.setAttribute("data-fold-reach", "");
      reaching.add(el);
    });
    if (going.length > 0) {
      goings = [...goings, ...going];
      join(found.joined);
      for (const { transcript } of going)
        joins.observe(transcript, { childList: true, subtree: true });
    }
    return found.moves.length + resized.size > 0;
  };
  const roots = [...before.keys()].filter((el) => !before.has(el.parentElement!));
  // What stands after a title is laid out where it ends up, and carried there: the title's room
  // ends with it. Given up at once, its last words would be gone and back a few frames later; taken
  // at once, they would lie under the buttons on their way.
  const keepTitles = () => {
    const titles = [...before.titles]
      .filter(([el]) => !besideFind(before, el))
      .map(([el, end]) => ({ el, lost: end - roomEnd(el) }))
      .filter(({ el, lost }) => el.checkVisibility() && Math.abs(lost) >= STILL)
      .map((title) => ({ ...title, own: getComputedStyle(title.el).marginInlineEnd }));
    for (const { el, lost, own } of titles)
      go(el, (fold) => ({ marginInlineEnd: `calc(${own} - ${aside(lost, fold)}px)` }));
    // Beside the open sidebar an open find bar can have the title's place. The title is back once
    // that bar is out of it, which is so for the last 60th of its way.
    const come = [rest + (now - rest) / 60];
    for (const root of roots)
      for (const el of root.querySelectorAll<HTMLElement>(TITLES))
        if (!before.titles.has(el) && el.checkVisibility())
          go(el, (fold) => ({ opacity: Math.max(0, 1 - aside(60, fold)) }), { bends: come });
  };
  /** The boxes that place themselves, as long as they have not. */
  let late = [...before.keys()].filter((el) => el.matches(PLACED));
  const start = () => {
    keepTitles();
    // One that has its width with the page is carried with it: a turn of its own would do it twice.
    late = late.filter((el) => {
      const [was, now] = [before.get(el)!, placeOf(el)];
      return (["x", "y", "width", "height"] as const).every(
        (side) => Math.abs(was[side] - now[side]) < STILL,
      );
    });
    apply(roots);
    // From here on the text is drawn on its way.
    before.holdPlace = () => undefined;
  };
  // Where something measures the page: after every other observer's turn in this frame, when it has
  // its width. Otherwise at once, which spares the browser a second round of the frame's work.
  const holds = (what: string) =>
    roots.map((root) => root.querySelector(what)).find((el) => el !== null);
  const last = holds(MEASURES_LAST);
  let first = true;
  const settled = new ResizeObserver(() => {
    settled.disconnect();
    // What lies deeper than what was measured has its turn after that, still in this frame. It has
    // none if it is not shown.
    const measured = first ? last : undefined;
    first = false;
    if (measured !== undefined && measured.getBoundingClientRect().width > 0)
      settled.observe(measured);
    else start();
  });
  if (last !== undefined || holds(MEASURES) !== undefined) settled.observe(roots[0]!);
  else start();

  let frames = LATE_FRAMES;
  let waiting = 0;
  const wait = () => {
    late = late.filter((el) => !apply([el]));
    if (late.length > 0 && frames-- > 0) waiting = requestAnimationFrame(wait);
  };
  if (late.length > 0) waiting = requestAnimationFrame(wait);
  const stop = () => {
    settled.disconnect();
    cancelAnimationFrame(waiting);
  };

  /** Keeps every part at the end of its way until it is let go of. */
  const stay = () => {
    held = true;
    for (const { running } of parts) running.effect!.updateTiming({ fill: "forwards" });
  };

  return {
    turn(back) {
      stop();
      under = back;
      const turned = parts.map((part) => ({ ...part, running: run(part.el, part.path, back) }));
      for (const { running } of parts) running.cancel();
      parts = turned;
      // A short way back can be over before a busy page has its turn.
      stay();
    },
    hold: stay,
    end() {
      stop();
      joins.disconnect();
      for (const { running } of parts) running.cancel();
      letGo([...grids, ...holders], copies);
      for (const el of reaching) {
        el.removeAttribute("data-fold-reach");
        el.style.removeProperty("--fold-inset");
        el.style.removeProperty("--fold-margin");
        el.style.removeProperty("--fold-over");
        el.style.removeProperty("--fold-back");
        if (el.matches("[data-dock-content]")) el.style.removeProperty("min-width");
      }
    },
  };
}
