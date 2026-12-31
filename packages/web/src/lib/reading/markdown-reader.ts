/**
 * What reading a Markdown document needs beside its text: an outline and a find. The state of both
 * (`useMarkdownReader`) belongs to the host, which draws the controls in its own title row
 * (library/workspace/src/web/files/reader-tools.tsx) and hands the state to the kit's
 * `DocumentReader`, which draws the text.
 *
 * **Outline.** Headings h1 to h4, read from the rendered text after every commit, so the outline is
 * the document's as it is on screen. With fewer than two there is none. When the reader is at
 * least `railMinWidth` wide the outline stands beside the text; narrower, it opens from its button.
 * A row scrolls the reader's own box, and nothing around it, to bring its heading to the top; the
 * current section follows the scroll (outline.ts has the reading line). A row just chosen stays
 * current until the reader scrolls by hand: a heading near the end can never reach the reading
 * line, and position alone would highlight a neighbour of what was chosen.
 *
 * **Find.** It searches the rendered text (find-dom.ts), whatever its case, and paints every hit
 * with the current one stronger. Typing jumps to the first hit; stepping wraps at either end and
 * scrolls only the reader's box. The text can still change under an open search (code blocks colour
 * themselves after they mount), which re-indexes after a pause and keeps the current hit. A reader
 * that goes away (another file opened, the editor taking its place) closes its find.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { MutableRefObject, RefObject } from "react";
import { hasNativeRAF } from "../defer-after-paint";
import { useElementWidth } from "../element-width";
import { clearHighlights, indexRegions, paintHits, revealHit } from "../find-dom";
import type { FindHit } from "../find-dom";
import { stepMatchIndex } from "../find-text";
import { useLiveSize } from "../live-size";
import { S } from "../strings";
import {
  OUTLINE_MIN_ENTRIES,
  OUTLINE_SELECTOR,
  activeEntry,
  outlineEntries,
  scrollTargetFor,
} from "./outline";
import type { OutlineEntry } from "./outline";

/** The reader's width (px) from which the outline stands beside the text rather than in a popover. */
export const READER_RAIL_MIN_WIDTH = 720;

/** Re-index this long after the rendered text last changed under an open search. */
const REINDEX_SETTLE_MS = 200;

/** Mod+F without Alt or Shift: the find key when the host names no binding. */
function isDefaultFindKey(event: KeyboardEvent): boolean {
  return (
    (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.code === "KeyF"
  );
}

/** The headings on screen and the outline they make. */
interface Outline {
  entries: OutlineEntry[];
  elements: HTMLElement[];
}

const NO_OUTLINE: Outline = { entries: [], elements: [] };

/** The outline of the headings under `content`, with each entry's element. */
function readOutline(content: HTMLElement): Outline {
  const elements: HTMLElement[] = [];
  const facts: { level: number; text: string }[] = [];
  for (const el of content.querySelectorAll<HTMLElement>(OUTLINE_SELECTOR)) {
    const text = (el.textContent ?? "").trim();
    if (text === "") continue;
    elements.push(el);
    facts.push({ level: Number(el.tagName.slice(1)), text });
  }
  return { entries: outlineEntries(facts), elements };
}

function sameOutline(a: Outline, b: Outline): boolean {
  return (
    a.elements.length === b.elements.length &&
    a.elements.every((el, i) => el === b.elements[i] && a.entries[i]!.text === b.entries[i]!.text)
  );
}

/** How far down the box's content an element starts, in px. */
function offsetIn(body: HTMLElement, el: HTMLElement): number {
  return el.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop;
}

export interface MarkdownReaderOptions {
  /** Whether a keydown is the find shortcut; the app passes the user's binding. */
  isFindKey?: (event: KeyboardEvent) => boolean;
  /** The find shortcut as the platform writes it ("⌘F"), for the find button's hint. */
  findShortcut?: string | null;
  /** The reader's width (px) from which the outline stands beside the text. */
  railMinWidth?: number;
}

/** A reader's state, shared by its text, its controls and its find bar wherever the host puts them. */
export interface MarkdownReaderState {
  /** A reader is on screen: the controls have a text to act on. */
  attached: boolean;
  /** The document has an outline (two or more headings). */
  hasOutline: boolean;
  /** The outline stands as a rail beside the text; otherwise it opens from the outline button. */
  rail: boolean;
  outline: readonly OutlineEntry[];
  /** The current section, an index into `outline`; -1 for none. */
  active: number;
  outlineOpen: boolean;
  setOutlineOpen: (open: boolean) => void;
  /** Scrolls the reader's box to entry `index`'s heading and makes it current. */
  goTo: (index: number) => void;
  findOpen: boolean;
  /** The find bar is on screen: open, over a reader that is. */
  findShown: boolean;
  query: string;
  setQuery: (query: string) => void;
  /** "3/12", the no-match word, or "" while the query is empty. */
  counter: string;
  canStep: boolean;
  step: (delta: 1 | -1) => void;
  openFind: () => void;
  closeFind: () => void;
  isFindKey: (event: KeyboardEvent) => boolean;
  findShortcut: string | null;
  /** The pieces' own wiring: the elements they measure and focus, and the hooks of the scroll box. */
  wiring: ReaderWiring;
}

/** How the reader's pieces reach each other's elements. */
interface ReaderWiring {
  root: RefObject<HTMLDivElement | null>;
  body: MutableRefObject<HTMLDivElement | null>;
  content: RefObject<HTMLDivElement | null>;
  rail: RefObject<HTMLElement | null>;
  input: RefObject<HTMLInputElement | null>;
  attach: () => void;
  detach: () => void;
  scheduleActive: () => void;
  unpin: () => void;
}

/** A reader's state, held by the host that draws its controls. */
export function useMarkdownReader({
  isFindKey = isDefaultFindKey,
  findShortcut = null,
  railMinWidth = READER_RAIL_MIN_WIDTH,
}: MarkdownReaderOptions = {}): MarkdownReaderState {
  const owner = useId();
  const root = useRef<HTMLDivElement | null>(null);
  const body = useRef<HTMLDivElement | null>(null);
  const content = useRef<HTMLDivElement | null>(null);
  const rail = useRef<HTMLElement | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  // Its host renders with this state (a whole files panel), so a drag changes it only where the
  // outline moves in or out of the text's side.
  const width = useElementWidth(root);
  const railFits = useLiveSize(width, (px) => (px ?? 0) >= railMinWidth);
  const [attached, setAttached] = useState(false);

  // ------------------------------------------------------------------------------ outline
  const [outline, setOutline] = useState<Outline>(NO_OUTLINE);
  const outlineRef = useRef(outline);
  outlineRef.current = outline;
  const [active, setActive] = useState(-1);
  const [outlineOpen, setOutlineOpen] = useState(false);
  /** The row just chosen, current until the reader is scrolled by hand. */
  const pinnedRef = useRef<number | null>(null);
  const frameRef = useRef(0);

  // Every commit re-reads the headings: the text, the host's children or a late block may have
  // changed them, and reading a handful of elements costs less than knowing which.
  useLayoutEffect(() => {
    const next = content.current === null ? NO_OUTLINE : readOutline(content.current);
    if (!sameOutline(outlineRef.current, next)) {
      pinnedRef.current = null;
      setOutline(next);
    }
  });

  const updateActive = (): void => {
    frameRef.current = 0;
    const box = body.current;
    if (box === null) return;
    if (pinnedRef.current !== null) {
      setActive(pinnedRef.current);
      return;
    }
    if (outlineRef.current.elements.length === 0) {
      setActive(-1);
      return;
    }
    const tops = outlineRef.current.elements.map((el) => offsetIn(box, el));
    setActive(
      activeEntry(tops, {
        top: box.scrollTop,
        height: box.scrollHeight,
        viewport: box.clientHeight,
      }),
    );
  };
  const scheduleActive = (): void => {
    if (frameRef.current !== 0) return;
    frameRef.current = requestAnimationFrame(updateActive);
  };
  // A new outline, or a new width (which reflows the text), moves the headings.
  // On native browsers, defer the initial getBoundingClientRect scan to rAF so mounting a
  // markdown document does not force a synchronous layout pass before first paint.
  useEffect(() => {
    const follow = () => (hasNativeRAF() ? scheduleActive() : updateActive());
    follow();
    return width.subscribe(follow);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outline, width]);
  useEffect(() => () => cancelAnimationFrame(frameRef.current), []);

  /** Releases a chosen row: the reader is being scrolled by hand. */
  const unpin = (): void => {
    if (pinnedRef.current === null) return;
    pinnedRef.current = null;
    scheduleActive();
  };

  const goTo = (index: number): void => {
    const box = body.current;
    const heading = outlineRef.current.elements[index];
    if (box === null || heading === undefined) return;
    box.scrollTop = scrollTargetFor(offsetIn(box, heading), {
      height: box.scrollHeight,
      viewport: box.clientHeight,
    });
    pinnedRef.current = index;
    setActive(index);
  };

  const hasOutline = outline.entries.length >= OUTLINE_MIN_ENTRIES;
  const showRail = hasOutline && railFits;

  // The rail keeps its current row in view as the reader scrolls past more headings than it shows.
  useEffect(() => {
    const box = rail.current;
    const row = box?.querySelector<HTMLElement>('[aria-current="location"]');
    if (box == null || row == null) return;
    // The rail is positioned, so a row's offset is measured from the rail's own top.
    const top = row.offsetTop;
    if (top < box.scrollTop) box.scrollTop = top;
    else if (top + row.offsetHeight > box.scrollTop + box.clientHeight)
      box.scrollTop = top + row.offsetHeight - box.clientHeight;
  }, [active, showRail]);

  // --------------------------------------------------------------------------------- find
  const [findOpen, setFindOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<FindHit[]>([]);
  const [current, setCurrent] = useState(-1);
  /** Bumped to re-index without anything else changing. */
  const [generation, setGeneration] = useState(0);
  const hitsRef = useRef<readonly FindHit[]>(hits);
  hitsRef.current = hits;
  const currentRef = useRef(current);
  currentRef.current = current;
  /** The next index keeps the current hit (the text changed under it) instead of starting over. */
  const keepRef = useRef(false);
  /** The next index scrolls to the current hit even though it keeps it (the hit had gone). */
  const revealRef = useRef(false);

  const focusQuery = (): void => {
    input.current?.focus();
    input.current?.select();
  };

  const openFind = (): void => {
    if (findOpen) focusQuery();
    else setFindOpen(true);
  };

  const endFind = useCallback((): void => {
    setFindOpen(false);
    setHits([]);
    setCurrent(-1);
    clearHighlights(owner);
  }, [owner]);
  const closeFind = useCallback((): void => {
    endFind();
    body.current?.focus({ preventScroll: true });
  }, [endFind]);

  // The find bar takes the caret as it opens.
  useEffect(() => {
    if (findOpen && attached) focusQuery();
  }, [findOpen, attached]);

  // Index: a new query starts on the first hit and shows it; a re-index of the same query keeps
  // the hit the reader was on.
  useEffect(() => {
    if (!findOpen) return;
    const text = content.current;
    const next =
      text === null || query === ""
        ? []
        : indexRegions([{ kind: "document", element: text }], {
            text: query,
            caseSensitive: false,
          });
    const keep = keepRef.current;
    const reveal = !keep || revealRef.current;
    keepRef.current = false;
    revealRef.current = false;
    const index =
      next.length === 0
        ? -1
        : keep
          ? Math.min(Math.max(currentRef.current, 0), next.length - 1)
          : 0;
    setHits(next);
    setCurrent(index);
    if (reveal && index >= 0) revealHit(next[index]!);
  }, [findOpen, query, generation, attached]);

  // Paint, apart from the index, so stepping between hits repaints without a re-walk.
  useEffect(() => {
    if (findOpen) paintHits(hits, current, owner);
  }, [findOpen, hits, current, owner]);
  useEffect(() => () => clearHighlights(owner), [owner]);

  // The rendered text changing under an open search (a code block colouring itself) re-indexes
  // once it settles, keeping the hit the reader is on.
  useEffect(() => {
    const text = content.current;
    if (!findOpen || query === "" || text === null || typeof MutationObserver === "undefined")
      return;
    let timer: number | null = null;
    const observer = new MutationObserver(() => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        keepRef.current = true;
        setGeneration((g) => g + 1);
      }, REINDEX_SETTLE_MS);
    });
    observer.observe(text, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [findOpen, query, attached]);

  const step = (delta: 1 | -1): void => {
    const list = hitsRef.current;
    if (list.length === 0) return;
    const index = stepMatchIndex(currentRef.current, list.length, delta);
    setCurrent(index);
    if (revealHit(list[index]!) === "gone") {
      // The text was re-rendered under the index: settle it, then show the same hit.
      currentRef.current = index;
      keepRef.current = true;
      revealRef.current = true;
      setGeneration((g) => g + 1);
    }
  };

  const attach = useCallback(() => setAttached(true), []);
  // A reader that goes away takes its find with it. The reader in its place takes the focus only if
  // it went with this one: someone typing elsewhere on the page goes on typing there.
  const detach = useCallback(() => {
    setAttached(false);
    const focused = document.activeElement;
    if (focused === null || focused === document.body || focused === input.current) closeFind();
    else endFind();
  }, [closeFind, endFind]);

  const counter =
    query === "" ? "" : hits.length === 0 ? S.find.noResults : `${current + 1}/${hits.length}`;

  return {
    attached,
    hasOutline,
    rail: showRail,
    outline: outline.entries,
    active,
    outlineOpen,
    setOutlineOpen,
    goTo,
    findOpen,
    findShown: findOpen && attached,
    query,
    setQuery,
    counter,
    canStep: hits.length > 0,
    step,
    openFind,
    closeFind,
    isFindKey,
    findShortcut,
    wiring: { root, body, content, rail, input, attach, detach, scheduleActive, unpin },
  };
}
