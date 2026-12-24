/**
 * Find bar: `find.open` (Mod+F by default) searches the region the focused element is inside,
 * `find.all` (Mod+Shift+F) searches every region on screen at once and lists what it found.
 * Both are registry commands (lib/shortcuts/registry.ts), so they are rebindable and suspended
 * behind a dialog or a menu like every other global shortcut. A command declines, leaving the
 * key to the browser's own find, when the focus is in no region and no conversation is on
 * screen: a page with nothing but the sidebar to search is better served by the browser.
 *
 * **What a region is** is lib/find-dom.ts's business: an element that opted in with
 * `data-find-region="<kind>"` — the conversation, the subagent panel's conversation, the
 * sidebar's Session list, the Files panel. This component only asks the DOM which of them are
 * on screen, and which one (if any) holds the focus, so adding a searchable surface is one
 * attribute on that surface and nothing here.
 *
 * **Escape closes the bar from inside it**, the way a browser's find bar does. The bar is not
 * an Escape layer: an open layer suspends every global shortcut, and the bar stays open while
 * the reader works in the page.
 *
 * **The page moves only when asked.** Typing re-indexes and re-counts on every keystroke, but
 * never scrolls: in a conversation that streams while you read it, a scroll that follows each
 * character typed is a scroll that fights the reader. Enter, the next/previous buttons and a
 * click on a result row are the three ways to travel to a hit, and the first of those only
 * travels on the second press — the first press is what shows you the match you already have
 * selected. (This is why `revealedRef` exists: the counter says "1/12" the moment a query
 * matches, and the page has deliberately not moved yet.)
 *
 * **Searching shows what was collapsed.** A work group mounts its rows only while it is open, so
 * a hit inside one the reader closed would be text this search cannot see. Once the query has
 * settled, the searched regions open their collapsed groups (lib/find-expand.ts); the groups'
 * own open/closed state is untouched, so clearing the query or closing the bar folds them back.
 * Mounting them is the one expensive step of a search, so it waits for a pause in the typing. The
 * count is taken again as soon as they are there. Until then the bar shows the hits it has, and
 * says nothing while it has none: "No results" is for a search that has read everything.
 *
 * **Content that was never loaded is the one thing this cannot fix**, and it says so instead:
 * a region that knows about more history carries `data-find-more`, which becomes the
 * "earlier content is not loaded — load and keep searching" row. Clicking it starts the same
 * backfill the region's own scroll affordance does (a `penguin:find-load-older` event on the
 * region element) and, when hits land above the reader, keeps the search going *upward* — the
 * next hit is the nearest one above where the reader was, not the top of the conversation.
 *
 * **Re-indexing is driven by mutation, debounced.** The transcript changes under the search
 * while it streams, so a stale index is the normal case rather than an error: the bar watches
 * the document (ignoring its own panel — see the observer's filter) and re-indexes after a
 * quiet spell, and any hit that has left the document gets one re-index to settle before the
 * bar gives up on it (`revealHit`'s "gone").
 *
 * **Where it stands.** In the conversation's header (find-slot.tsx): in the room between the title
 * and the buttons, or on a line of its own under them, so it covers neither and the text being
 * read does not move. With no conversation header on screen it floats at the window's end: at
 * the bottom of a page whose header holds its own search and buttons, else at the top.
 *
 * **What gives way.** The query stays readable: its field keeps 10rem at every width, and the count
 * has its room from the start, so nothing in the row moves as figures come. In a short row "load
 * earlier content" is its icon; in a shorter one that button, match case and the scope stand in a
 * menu; in the shortest the controls go on a line of their own under the field.
 *
 * **Composition.** One row: the kit's `FindBar` (input, count, match case, scope, previous, next,
 * close) and, while there is some, the "load earlier content" button. While every region
 * is searched, the hits hang under the row as the kit's `Command` list (`CommandGroup` per region,
 * `CommandItem` per hit, the current hit its selected item: the query field drives it, so the list
 * never filters on its own).
 *
 * The bar is not one of the kit's layers (a popover or a dialog): an open layer suspends every
 * global shortcut, and the bar answers `find.open` / `find.all` while it is open, and stays open
 * while the reader works in the page.
 */
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { CaseSensitiveIcon, EllipsisIcon, HistoryIcon, LayersIcon } from "lucide-react";

import {
  Button,
  Card,
  Command,
  CommandGroup,
  CommandItem,
  CommandList,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  FindBar as KitFindBar,
  FindBarClose,
  FindBarControls,
  FindBarCount,
  FindBarInput,
  FindBarMatchCase,
  FindBarNext,
  FindBarPrevious,
  InputGroupButton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import { S } from "../../lib/strings";
import { isRevealed, revealCollapsedIn } from "../../lib/find-expand";
import {
  FIND_LOAD_OLDER_EVENT,
  FIND_MORE_ATTR,
  clearHighlights,
  findRegions,
  hitSnippet,
  indexRegions,
  paintHits,
  revealHit,
  type FindHit,
  type FindRegion,
  type RevealResult,
} from "../../lib/find-dom";
import { sayReaderJump } from "../../lib/reader-jump";

import { stepMatchIndex } from "../../lib/find-text";
import { onCommand } from "../../lib/shortcuts/dispatcher";
import { ChordKbd, CommandKbd } from "../ui/chord-kbd";
import { findSlotFor, openSlot, pageHeaderShown, useFindSlots } from "./find-slot";
import type { Chord } from "../../lib/shortcuts/types";

/** The fixed keys the query field answers to, shown beside the buttons that do the same. */
const KEY_NEXT: Chord = { code: "Enter", mod: false, ctrl: false, alt: false, shift: false };
const KEY_PREVIOUS: Chord = { ...KEY_NEXT, shift: true };
const KEY_CLOSE: Chord = { ...KEY_NEXT, code: "Escape" };

/** Attribute a container opts in with (lib/find-dom.ts); read off the focused element's ancestors. */
const REGION_ATTR = "data-find-region";
/** Re-index this long after the last change to the searched DOM. */
const MUTATION_DEBOUNCE_MS = 300;
/** …and this long after the FIRST of a burst, so a stream that never pauses is still re-indexed. */
const MUTATION_MAX_WAIT_MS = 1_500;
/** Collapsed groups open for a query that has stayed unchanged this long. */
const REVEAL_SETTLE_MS = 300;
/** Characters of context shown on either side of a hit in the aggregated list. */
const SNIPPET_RADIUS = 40;
/** Result rows drawn at once; the rest are counted (S.find.moreRows) instead of rendered. */
const MAX_ROWS = 50;
/** The bar fades in on the panel that is marked as opening. */
const OPENING =
  "transition-opacity duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast) data-opening:starting:opacity-0";

/**
 * Match case, the scope and "load earlier content": on the row where it has room for each, in a
 * menu where it is shorter. A finger's larger buttons take the step sooner. A row shorter still
 * gives the controls a line of their own, with room again, until that line is short too.
 */
const ON_ROW =
  "@max-[20rem]/find-row:hidden @max-[30rem]/find-row:@min-[26rem]/find-row:hidden pointer-coarse:@max-[36rem]/find-row:@min-[28rem]/find-row:hidden";
const IN_MENU =
  "hidden @max-[20rem]/find-row:inline-flex @max-[30rem]/find-row:@min-[26rem]/find-row:inline-flex pointer-coarse:@max-[36rem]/find-row:@min-[28rem]/find-row:inline-flex";

/** A position in the document: a hit's start, kept across the backfill that prepends above it. */
interface Position {
  node: Node;
  offset: number;
}

/** Where "load and keep searching" resumes once the backfill lands. */
interface Anchor {
  /** The start of the hit the reader was on; null when there was none, so every hit lies above. */
  at: Position | null;
  /** How many hits lay above it when the backfill was asked for. */
  above: number;
}

function goToHit(hit: FindHit): RevealResult {
  sayReaderJump(hit.range.startContainer.parentElement);
  return revealHit(hit);
}

/** The name of a region kind, for the scope button and the result rows. */
function regionLabel(kind: string): string {
  switch (kind) {
    case "conversation":
      return S.find.regionConversation;
    case "subagent":
      return S.find.regionSubagent;
    case "sessions":
      return S.find.regionSessions;
    case "files":
      return S.find.regionFiles;
    default:
      return kind;
  }
}

/** The region an element sits in, if any. */
function regionOf(element: Element | null): FindRegion | null {
  const container = element?.closest<HTMLElement>(`[${REGION_ATTR}]`) ?? null;
  if (container === null) return null;
  return { kind: container.dataset["findRegion"] ?? "", element: container };
}

/** The region a search falls back to when the focus is in none: the conversation, if one is on screen. */
function conversationRegion(regions: readonly FindRegion[]): FindRegion | null {
  return regions.find((r) => r.kind === "conversation") ?? null;
}

/**
 * The index of the last hit that starts before `at` in document order, or the last hit of all
 * when `at` is null; -1 when none does. Hits are in document order, so the walk stops at the
 * first one at or past `at`. A hit whose node has left the document is skipped.
 */
function lastHitAbove(hits: readonly FindHit[], at: Position | null): number {
  if (at === null) return hits.length - 1;
  let best = -1;
  for (let i = 0; i < hits.length; i++) {
    const start = hits[i]!.range.startContainer;
    if (start === at.node) {
      if (hits[i]!.range.startOffset < at.offset) {
        best = i;
        continue;
      }
      break;
    }
    if (!start.isConnected) continue;
    if ((at.node.compareDocumentPosition(start) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0) break;
    best = i;
  }
  return best;
}

/** The hit a query starts on: the first one, or none. */
function firstIndex(hits: readonly FindHit[]): number {
  return hits.length > 0 ? 0 : -1;
}

function sameElements(a: readonly Element[], b: readonly Element[]): boolean {
  return a.length === b.length && a.every((element, i) => element === b[i]);
}

/** Pressing a control keeps the caret in the query field, so Enter goes on stepping. */
const keepFocus = (e: { preventDefault: () => void }): void => e.preventDefault();

export function FindBar() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  /** Search every region at once (`find.all`) instead of one. */
  const [allRegions, setAllRegions] = useState(false);
  /**
   * The region the command found the focus in. It is the scope while `allRegions` is false, and
   * the way back from the widened search while it is true — so it is kept either way, rather
   * than cleared when the scope widens.
   */
  const [region, setRegion] = useState<HTMLElement | null>(null);
  const [hits, setHits] = useState<FindHit[]>([]);
  const [current, setCurrent] = useState(-1);
  /** The last index read every row, those of collapsed groups included. */
  const [complete, setComplete] = useState(false);
  /** The regions the last index searched: the ones whose collapsed groups a query opens. */
  const [scope, setScope] = useState<readonly HTMLElement[]>([]);
  /** Regions that hold content this search could not reach (see `data-find-more`). */
  const [moreRegions, setMoreRegions] = useState<HTMLElement[]>([]);
  /** Bumped to ask for a re-index without any other input changing. */
  const [generation, setGeneration] = useState(0);
  /** The header the bar stands in; null while it floats. */
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const slots = useFindSlots(open);

  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  /** The live hit list, for the handlers that travel between hits (state is a paint behind them). */
  const hitsRef = useRef<readonly FindHit[]>([]);
  hitsRef.current = hits;
  /** Open state for the command handlers, which are registered once. */
  const openRef = useRef(false);
  openRef.current = open;
  /** Where focus goes when the bar closes. */
  const restoreRef = useRef<HTMLElement | null>(null);
  /** The query field holds the keyboard: it keeps it when the bar moves to another header. */
  const typingRef = useRef(false);

  /** A re-index was asked for by a mutation: keep the reader's selection where it was. */
  const keepRef = useRef(false);
  /** The hit the mutation-driven re-index should scroll to once it has indexed (a "gone" retry, or a backfill). */
  const revealAfterRef = useRef(false);
  /** A "gone" hit gets exactly one re-index to settle, so a stream cannot loop this. */
  const goneTriedRef = useRef(false);
  /** The hit last scrolled to; differs from `current` after a query or scope change moved the selection. */
  const revealedRef = useRef(-1);
  /** Where the backfill that was just triggered should keep searching from. */
  const anchorRef = useRef<Anchor | null>(null);

  const close = () => {
    // The groups fold around the hit the reader went to.
    const at = revealedRef.current === current ? hits[current] : undefined;
    revealCollapsedIn([], at?.range.startContainer.parentElement);
    setOpen(false);
    setHits([]);
    setCurrent(-1);
    setComplete(false);
    setScope([]);
    setMoreRegions([]);
    keepRef.current = false;
    revealAfterRef.current = false;
    goneTriedRef.current = false;
    revealedRef.current = -1;
    anchorRef.current = null;
    clearHighlights();
  };

  // The two commands. Pressed again while the bar has the focus, a command keeps the region and
  // only switches between one region and all of them; pressed elsewhere, it re-reads where the
  // focus is. Either way it re-indexes: the point of pressing it again is to look at the page as
  // it is now.
  useEffect(() => {
    const inBar = (active: Element | null): boolean =>
      openRef.current && active !== null && (panelRef.current?.contains(active) ?? false);
    const targetOf = (active: Element | null): FindRegion | null =>
      regionOf(active) ?? conversationRegion(findRegions());
    const canBegin = (): boolean =>
      inBar(document.activeElement) || targetOf(document.activeElement) !== null;
    const begin = (all: boolean): boolean => {
      const active = document.activeElement;
      if (!inBar(active)) {
        const target = targetOf(active);
        if (target === null) return false;
        restoreRef.current = active instanceof HTMLElement ? active : null;
        setRegion(target.element);
        setSlot(findSlotFor(target.element));
      }
      // A backfill's anchor counts hits in the scope it was asked in.
      anchorRef.current = null;
      setAllRegions(all);
      setOpen(true);
      setGeneration((g) => g + 1);
      // Already open, the focus effect below does not run again.
      inputRef.current?.focus();
      inputRef.current?.select();
      return true;
    };
    const offs = [
      onCommand("find.open", () => begin(false), canBegin),
      onCommand("find.all", () => begin(true), canBegin),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, []);

  // It fades in at its place when it opens, as the command palette does (DESIGN.md, "No motion on
  // frequent keyboard actions"), and only then: an open bar that moves to another header stands
  // there at once. Marked here, before a focus below makes the browser work out its first style.
  useLayoutEffect(() => {
    if (open) panelRef.current?.setAttribute("data-opening", "");
  }, [open]);
  // Another conversation came on screen under the open bar: it moves to that one's header, and
  // what was found in the last one says nothing of it.
  useLayoutEffect(() => {
    if (!open) return;
    const next = findSlotFor(region);
    // The bar's own move is a change of the page, so another index follows.
    if (next !== slot) setComplete(false);
    setSlot(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slots]);
  useLayoutEffect(() => {
    if (!open || slot === null) return;
    if (typingRef.current) inputRef.current?.focus();
    return openSlot(slot);
  }, [open, slot]);

  // Focus the query field when the bar opens (and hand focus back when it closes).
  useEffect(() => {
    if (open) {
      inputRef.current?.focus();
      inputRef.current?.select();
      return;
    }
    const restore = restoreRef.current;
    restoreRef.current = null;
    if (restore !== null && restore.isConnected) restore.focus();
  }, [open]);

  // A settled query opens the collapsed groups of the searched regions; an empty one, or a closed
  // bar, folds them back at once. The timer restarts on every keystroke without folding anything
  // already open, so typing on in an open search does not make the page jump.
  useEffect(() => {
    if (!open || query === "") {
      revealCollapsedIn([]);
      return;
    }
    const timer = window.setTimeout(() => {
      const wasRead = isRevealed(scope);
      revealCollapsedIn(scope);
      if (wasRead) return;
      keepRef.current = true;
      setGeneration((g) => g + 1);
    }, REVEAL_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [open, query, scope]);
  useEffect(() => () => revealCollapsedIn([]), []);

  // Re-index. Everything that decides what is searched or where the selection sits is settled
  // here rather than in the handlers, so a stale DOM is always re-read before anything is
  // scrolled to.
  useEffect(() => {
    if (!open) return;
    if (region !== null && !region.isConnected) {
      // The panel that held the region closed under the search: fall back rather than keep
      // reporting hits from a detached tree.
      setRegion(null);
      return;
    }
    const regions = findRegions();
    const scoped = region === null ? [] : regions.filter((r) => r.element === region);
    const fallback = conversationRegion(regions);
    const searched: readonly FindRegion[] = allRegions
      ? regions
      : scoped.length > 0
        ? scoped
        : fallback === null
          ? []
          : [fallback];
    const next = indexRegions(searched, { text: query, caseSensitive });
    setHits(next);
    const elements = searched.map((r) => r.element);
    // With no region there, as while a conversation loads, nothing has been read.
    setComplete(elements.length > 0 && isRevealed(elements));
    setScope((prev) => (sameElements(prev, elements) ? prev : elements));
    setMoreRegions(
      searched.filter((r) => r.element.hasAttribute(FIND_MORE_ATTR)).map((r) => r.element),
    );

    // The hit the reader was on was re-rendered away: there is nothing to resume from.
    const stale = anchorRef.current?.at?.node.isConnected === false;
    const anchor = stale ? null : anchorRef.current;
    anchorRef.current = anchor;
    const above = anchor === null ? -1 : lastHitAbove(next, anchor.at);
    let index: number;
    if (anchor !== null && above + 1 > anchor.above) {
      // The backfill landed hits above the reader: continue upward from where they were.
      anchorRef.current = null;
      index = above;
      revealAfterRef.current = true;
    } else if (keepRef.current) {
      // A streaming repaint of the same search: the selection stays on the same hit.
      index =
        current < 0 || next.length === 0 ? firstIndex(next) : Math.min(current, next.length - 1);
    } else {
      // A new query or scope, or a fresh command: the first hit, and the page does not move.
      index = firstIndex(next);
      revealedRef.current = -1;
    }
    keepRef.current = false;
    setCurrent(index);

    const hit = revealAfterRef.current ? next[index] : undefined;
    revealAfterRef.current = false;
    if (hit !== undefined) {
      if (goToHit(hit) === "scrolled") {
        revealedRef.current = index;
      } else if (!goneTriedRef.current) {
        // The index this was built from has since left the document (a stream trimmed its
        // window, say). One more pass, against the DOM that now exists, settles it.
        goneTriedRef.current = true;
        keepRef.current = true;
        revealAfterRef.current = true;
        setGeneration((g) => g + 1);
      }
    }
    // `current` is read only by the "keep the selection" branch, and re-running this effect
    // when it changes by itself would re-index on every Next/Prev.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, query, caseSensitive, allRegions, region, generation]);

  // Paint. Separate from the index above so travelling between hits repaints without a re-walk.
  useEffect(() => {
    if (!open) return;
    paintHits(hits, current);
  }, [open, hits, current]);

  // The page under the search changes while it streams: re-index after the changes quiet down,
  // and at least once per burst so a stream that never stops is still searchable.
  useEffect(() => {
    if (!open || query === "") return;
    let debounce: number | null = null;
    let cap: number | null = null;
    const reindex = (): void => {
      if (debounce !== null) window.clearTimeout(debounce);
      if (cap !== null) window.clearTimeout(cap);
      debounce = null;
      cap = null;
      keepRef.current = true;
      setGeneration((g) => g + 1);
    };
    const observer = new MutationObserver((records) => {
      // The bar's own panel mutates on every re-index (the counter, the result list) — reacting
      // to that would be a re-index loop with itself.
      const panel = panelRef.current;
      const foreign = records.some(
        (r) => panel === null || (r.target !== panel && !panel.contains(r.target)),
      );
      if (!foreign) return;
      if (debounce !== null) window.clearTimeout(debounce);
      debounce = window.setTimeout(reindex, MUTATION_DEBOUNCE_MS);
      if (cap === null) cap = window.setTimeout(reindex, MUTATION_MAX_WAIT_MS);
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      if (debounce !== null) window.clearTimeout(debounce);
      if (cap !== null) window.clearTimeout(cap);
    };
  }, [open, query]);

  /** Show a hit: select it, and scroll to it — unless it is not there any more, which re-indexes. */
  const goTo = (index: number): void => {
    if (index < 0) return;
    setCurrent(index);
    goneTriedRef.current = false;
    const hit = hitsRef.current[index];
    if (hit === undefined) return;
    if (goToHit(hit) === "gone") {
      goneTriedRef.current = true;
      keepRef.current = true;
      revealAfterRef.current = true;
      setGeneration((g) => g + 1);
      return;
    }
    revealedRef.current = index;
  };

  /** Next/previous. The first press only shows the hit already selected (see the file header). */
  const step = (delta: number): void => {
    const list = hitsRef.current;
    if (list.length === 0) return;
    if (revealedRef.current !== current) goTo(current);
    else goTo(stepMatchIndex(current, list.length, delta));
  };

  /** The backfill: ask every region that has older content, and keep searching from where we are. */
  const loadMore = (): void => {
    const hit = hitsRef.current[current];
    anchorRef.current = {
      at:
        hit === undefined
          ? null
          : { node: hit.range.startContainer, offset: hit.range.startOffset },
      above: hit === undefined ? hitsRef.current.length : current,
    };
    goneTriedRef.current = false;
    for (const regionElement of moreRegions) {
      regionElement.dispatchEvent(new CustomEvent(FIND_LOAD_OLDER_EVENT, { bubbles: false }));
    }
    keepRef.current = true;
    setGeneration((g) => g + 1);
  };

  const onQueryChange = (value: string): void => {
    setQuery(value);
    // An anchor belongs to the backfill that is running; a new query abandons it.
    anchorRef.current = null;
    goneTriedRef.current = false;
  };

  const onPanelKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    // A popover the page left open must not take this Escape as its own as well.
    e.stopPropagation();
    close();
  };

  if (!open) return null;

  const shown = hits.slice(0, MAX_ROWS);
  const scopeLabel =
    region === null
      ? null
      : allRegions
        ? S.find.scopeThisRegion(regionLabel(region.dataset["findRegion"] ?? ""))
        : S.find.scopeAll;
  /** The shown hits in runs of one region (hits come in document order, region by region). */
  const groups: Array<{ region: string; hits: Array<{ hit: FindHit; index: number }> }> = [];
  shown.forEach((hit, index) => {
    const last = groups[groups.length - 1];
    if (last !== undefined && last.region === hit.region) last.hits.push({ hit, index });
    else groups.push({ region: hit.region, hits: [{ hit, index }] });
  });

  const toggleScope = (): void => {
    anchorRef.current = null;
    setAllRegions((v) => !v);
  };
  /**
   * `Command` takes Enter, Home and End from all that stands in it, for its list. On a button they
   * are the button's: Enter presses it.
   */
  const keepButtonKeys = (e: ReactKeyboardEvent): void => {
    if (!["Enter", "Home", "End"].includes(e.key)) return;
    if ((e.target as Element).closest("button")) e.stopPropagation();
  };
  const row = (
    // On the shortest line the field's own controls go under it, or they would leave no room to read
    // the query; under a finger they are larger, so it comes sooner.
    <div
      className="@container/find-row flex w-full flex-wrap items-center gap-1"
      onKeyDown={keepButtonKeys}
    >
      <KitFindBar
        className="min-w-0 grow basis-56 @max-[26rem]/find-row:h-auto @max-[26rem]/find-row:flex-wrap pointer-coarse:@max-[28rem]/find-row:h-auto pointer-coarse:@max-[28rem]/find-row:flex-wrap"
        query={query}
        onQueryChange={onQueryChange}
        index={current}
        count={hits.length}
        searching={!complete}
        onNext={() => step(1)}
        onPrevious={() => step(-1)}
        onClose={close}
        matchCase={caseSensitive}
        onMatchCaseChange={setCaseSensitive}
      >
        <FindBarInput
          ref={inputRef}
          className="placeholder-shown:text-ellipsis"
          placeholder={allRegions ? S.find.placeholderAll : S.find.placeholder}
          onFocus={() => (typingRef.current = true)}
          onBlur={() => (typingRef.current = false)}
        />
        <FindBarControls className="@max-[26rem]/find-row:w-full @max-[26rem]/find-row:justify-end @max-[26rem]/find-row:pb-1 pointer-coarse:pb-0! pointer-coarse:@max-[28rem]/find-row:w-full pointer-coarse:@max-[28rem]/find-row:justify-end">
          {/* Room for "1234/5678" and "No results" from the start: the query keeps its place. */}
          <FindBarCount className="min-w-16" />
          <FindBarMatchCase aria-label={S.find.caseSensitive} className={ON_ROW} />
          {/* Widening covers everything on screen; narrowing goes back to the region the command
              found the focus in. Both re-index from scratch (a new query, in effect). The tooltip
              holds the chord that does the same from the keyboard. */}
          {scopeLabel !== null && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <InputGroupButton
                    size="icon-xs"
                    aria-label={scopeLabel}
                    className={cn(ON_ROW, allRegions && "bg-accent text-foreground")}
                    onMouseDown={keepFocus}
                    onClick={toggleScope}
                  />
                }
              >
                <LayersIcon />
              </TooltipTrigger>
              <TooltipContent>
                {scopeLabel} <CommandKbd id={allRegions ? "find.open" : "find.all"} />
              </TooltipContent>
            </Tooltip>
          )}
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger
                render={
                  <DropdownMenuTrigger
                    render={
                      <InputGroupButton
                        size="icon-xs"
                        aria-label={S.find.options}
                        className={cn(
                          IN_MENU,
                          (caseSensitive || allRegions) && "bg-accent text-foreground",
                        )}
                      />
                    }
                  />
                }
              >
                <EllipsisIcon />
              </TooltipTrigger>
              <TooltipContent>{S.find.options}</TooltipContent>
            </Tooltip>
            {/* What is picked goes for the query: the caret is back in it. */}
            <DropdownMenuContent align="end" finalFocus={inputRef} className="w-auto">
              <DropdownMenuCheckboxItem
                checked={caseSensitive}
                onCheckedChange={setCaseSensitive}
                closeOnClick
              >
                <CaseSensitiveIcon />
                {S.find.caseSensitive}
              </DropdownMenuCheckboxItem>
              {scopeLabel !== null && (
                <DropdownMenuItem onClick={toggleScope}>
                  <LayersIcon />
                  {scopeLabel}
                </DropdownMenuItem>
              )}
              {moreRegions.length > 0 && (
                <DropdownMenuItem disabled={query === ""} onClick={loadMore}>
                  <HistoryIcon />
                  {S.find.loadMoreAction}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          {/* Each step and close button names the key that does the same from the field. */}
          <Tooltip>
            <TooltipTrigger render={<FindBarPrevious aria-label={S.find.prev} />} />
            <TooltipContent>
              {S.find.prev} <ChordKbd chord={KEY_PREVIOUS} />
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger render={<FindBarNext aria-label={S.find.next} />} />
            <TooltipContent>
              {S.find.next} <ChordKbd chord={KEY_NEXT} />
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger render={<FindBarClose aria-label={S.find.close} />} />
            <TooltipContent>
              {S.find.close} <ChordKbd chord={KEY_CLOSE} />
            </TooltipContent>
          </Tooltip>
        </FindBarControls>
      </KitFindBar>
      {/* There before anything is typed: coming with the first letter it took the field's room. */}
      {moreRegions.length > 0 && (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="sm"
                className={cn("ms-auto pointer-coarse:min-h-10 pointer-coarse:min-w-10", ON_ROW)}
                disabled={query === ""}
                aria-label={S.find.loadMoreAction}
                onMouseDown={keepFocus}
                onClick={loadMore}
              />
            }
          >
            <HistoryIcon />
            <span className="hidden @min-[41rem]/find-row:inline pointer-coarse:@max-[46rem]/find-row:hidden">
              {S.find.loadMoreAction}
            </span>
          </TooltipTrigger>
          <TooltipContent>{S.find.loadMore}</TooltipContent>
        </Tooltip>
      )}
    </div>
  );
  const results = allRegions && shown.length > 0 && (
    <CommandList className={cn("max-h-none min-h-0 flex-1", slot === null && "border-y")}>
      {groups.map((group, g) => (
        <CommandGroup key={`${group.region}:${g}`} heading={regionLabel(group.region)}>
          {group.hits.map(({ hit, index }) => {
            const snippet = hitSnippet(hit, SNIPPET_RADIUS);
            return (
              <CommandItem
                key={index}
                value={`hit-${index}`}
                onMouseDown={keepFocus}
                onSelect={() => goTo(index)}
              >
                <span className="min-w-0 flex-1 truncate text-muted-foreground">
                  {snippet.before}
                  <mark className="bg-transparent font-medium text-foreground">{snippet.hit}</mark>
                  {snippet.after}
                </span>
              </CommandItem>
            );
          })}
        </CommandGroup>
      ))}
      {hits.length > shown.length && (
        <p className="px-3 py-2 text-xs text-muted-foreground">
          {S.find.moreRows(hits.length - shown.length)}
        </p>
      )}
    </CommandList>
  );
  // The current hit is the list's selected item, and the query field drives it: Enter and F3 step
  // (Shift backward), and ↓ ↑ too, as a browser's find bar does. The field sits inside the Command
  // root so the selected hit scrolls into view in the list as it moves.
  const command = {
    shouldFilter: false,
    vimBindings: false,
    value: current >= 0 ? `hit-${current}` : "",
    label: S.find.resultsLabel,
  };

  if (slot === null) {
    const low = pageHeaderShown();
    return (
      <Card
        ref={panelRef}
        size="sm"
        data-find-skip
        data-find-panel
        onKeyDown={onPanelKeyDown}
        className={cn(
          OPENING,
          "fixed end-3 z-handle max-h-[70vh] w-[27rem] max-w-[calc(100vw-1.5rem)] gap-0 overflow-hidden py-0 shadow-lg",
          low ? "bottom-3" : "top-[calc(var(--window-band-height,0px)+0.75rem)]",
        )}
      >
        {/* At the bottom the results grow upwards, so the field stays where it is. */}
        <Command {...command} className={cn("min-h-0 bg-transparent", low && "flex-col-reverse")}>
          <div className="shrink-0">{row}</div>
          {results}
        </Command>
      </Card>
    );
  }
  return createPortal(
    <div
      ref={panelRef}
      data-find-skip
      data-find-panel
      onKeyDown={onPanelKeyDown}
      className={cn(OPENING, "relative w-full")}
    >
      <Command {...command} className="h-auto overflow-visible rounded-none! bg-transparent p-0">
        {row}
        {results && (
          <Card
            size="sm"
            className="absolute inset-x-0 top-[calc(100%+0.25rem)] max-h-[min(24rem,50vh)] gap-0 overflow-hidden py-0 shadow-lg"
          >
            {results}
          </Card>
        )}
      </Command>
    </div>,
    slot,
  );
}
