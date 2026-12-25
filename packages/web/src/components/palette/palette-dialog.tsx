/**
 * The search palette's panel: a field, a meta row (what the list shows, where it searches, the
 * keys, the count), the results grouped by source, and the filter tabs along the foot.
 *
 * The field is the combobox and keeps the focus from opening to closing; the list under it
 * (palette-rows.tsx) is its listbox, whose lit row is announced through `aria-activedescendant`.
 * The keys: the arrows, Page Up and Down, Home and End move the highlight; Enter opens the lit
 * row and ⌘Enter runs its second action; Tab and Shift+Tab (or ← → in an empty field) switch the
 * filter tab; Backspace in an empty field leaves a tab for All; and a prefix typed first narrows
 * the search: `>` commands, `@` Agents, `#` conversations.
 *
 * What a frame carries is bounded. The panel opens as the field alone, in the frame of the key;
 * the results mount in the next, and the sources that read a server or draw costly marks answer
 * after that. A key typed writes the field and nothing else in its frame; the results follow in
 * the next. A key that acts on the list (Enter, an arrow) first brings it up to what is typed.
 *
 * Each source is a hook, run inside the results' own render, so an arriving answer draws the
 * panel once. All of them run for as long as the panel is open: a tab switch only changes which
 * are asked, and those left out keep the answer they had.
 */
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  ReactNode,
} from "react";
import { flushSync } from "react-dom";
import {
  Button,
  Command,
  CommandDialog,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Kbd,
  Spinner,
  useScrollFade,
} from "@prismshadow/penguin-kit";
import { HistoryIcon, SearchIcon } from "kubai-icons-react/line";
import { LineIcon } from "../ui/group-list";
import { S } from "../../lib/strings";
import { commandKeyHeld, modHeld } from "../../lib/shortcuts/mod-held";
import type { Chord } from "../../lib/shortcuts/types";
import { afterPaint } from "../../lib/palette/frames";
import { arrangeSections, listedOf, type SourceRows } from "../../lib/palette/palette-arrange";
import {
  closePalette,
  dismissPalette,
  hostPaletteField,
  paletteGone,
  paletteState,
  usePaletteState,
} from "../../lib/palette/palette-store";
import {
  HEADING_REM,
  LIST_PAD_REM,
  layOut,
  rowHeight,
  rowsIn,
  type PaletteEntry,
  type PaletteMove,
} from "../../lib/palette/palette-view";
import { forgetQuery, readRecentQueries, rememberQuery } from "../../lib/palette/recent-queries";
import {
  PALETTE_TABS,
  type PaletteItem,
  type PalettePlace,
  type PaletteQuery,
  type PaletteSource,
  type PaletteSourceResult,
  type PaletteTab,
} from "../../lib/palette/palette-types";
import { useCoarsePointer } from "../../lib/use-coarse-pointer";
import { ChordKbd } from "../ui/chord-kbd";
import { FULL_ROOM_REM, PaletteRows, type PaletteListHandle } from "./palette-rows";

/** Rows per group: a few of each source in All, the whole answer (to a bound) on a source's own tab. */
const ALL_RECENT_ROWS = 3;
const ALL_RESULT_ROWS = 5;
const TAB_ROWS = 50;
/** Recent searches offered: the list is for things to open, and these stand among them. */
const RECENT_QUERY_ROWS = 2;
/** Their group's name among the sections. */
const RECENT_QUERIES = "recent-queries";
/** How long typing pauses before the new count is announced. */
const ANNOUNCE_DELAY_MS = 600;
/** How long the list may stand empty before a line in it says that the search goes on. */
const SEARCHING_DELAY_MS = 300;

const NO_ITEMS: readonly PaletteItem[] = [];
const RECENT_QUERY_MARK = <LineIcon icon={HistoryIcon} />;

/** One key per source object: re-registering an id with another hook remounts the results. */
const sourceKeys = new WeakMap<PaletteSource, number>();
let nextSourceKey = 0;
function sourceKey(source: PaletteSource): string {
  let key = sourceKeys.get(source);
  if (key === undefined) {
    key = nextSourceKey++;
    sourceKeys.set(source, key);
  }
  return `${source.id}#${key}`;
}

/** The scope prefixes, typed as the field's first character, in what a Chinese input method gives too. */
const PREFIXES: Readonly<Record<string, PaletteTab>> = {
  ">": "commands",
  "@": "agents",
  "#": "conversations",
  "》": "commands",
  "＞": "commands",
  "＠": "agents",
  "＃": "conversations",
};

export interface PalettePlacePicker {
  /**
   * The picker's trigger and menu, drawn by the host that knows the Projects and machines. The
   * menu mounts only while it is open: opening the panel mounts a plain button.
   */
  render: (props: { open: boolean; onOpenChange: (open: boolean) => void }) => ReactNode;
}

export interface PaletteDialogProps {
  sources: readonly PaletteSource[];
  place: PalettePlace;
  placePicker?: PalettePlacePicker | undefined;
  /** Whose recent searches to show and keep. */
  userId: string | null;
  /** Hears each commit of the results themselves (a test counts them). */
  onResultsCommit?: () => void;
}

/**
 * The keys are read in the field, so the caret never leaves it: a press anywhere else in the panel
 * is refused its focus. The field keeps its own press (it places the caret), and so does a menu
 * opened from the panel, which is drawn outside it.
 */
function keepCaret(event: ReactMouseEvent<HTMLElement>): void {
  const target = event.target as Element;
  if (event.currentTarget.contains(target) && target.closest("input") === null)
    event.preventDefault();
}

/** The panel has left the page: a page an item went to takes the caret (its composer waited). */
function leftThePage(): void {
  if (!paletteState().open) paletteGone();
}

/** The panel, mounted by a host; it draws nothing while the palette is closed. */
export function PaletteDialog({
  sources,
  place,
  placePicker,
  userId,
  onResultsCommit,
}: PaletteDialogProps) {
  const { open, opening, tab, query } = usePaletteState();
  // The same element from one render to the next: closing the panel does not draw it again.
  const panel = useMemo(
    () => (
      // Keyed by the opening: each one starts over on the tab and text it asked for.
      <Command
        key={opening}
        // The root alone: the panel has a list of its own (palette-rows.tsx) and reads the keys
        // itself. cmdk's Ctrl+J/K/N/P would take Ctrl+K, the palette's own close off macOS.
        shouldFilter={false}
        vimBindings={false}
        label={S.commandPalette.title}
        onMouseDown={keepCaret}
        // The kit's root fills its box; here it is the panel's whole height, laid out by its parts.
        className="h-auto! min-h-0 bg-transparent"
      >
        <PalettePanel
          sources={sources}
          place={place}
          placePicker={placePicker}
          userId={userId}
          initialTab={tab}
          initialQuery={query}
          onResultsCommit={onResultsCommit}
        />
      </Command>
    ),
    [opening, tab, query, sources, place, placePicker, userId, onResultsCommit],
  );
  // While it fades it is the panel it was, wherever the app goes meanwhile.
  const [shown, setShown] = useState(panel);
  if (open && shown !== panel) setShown(panel);
  return (
    <CommandDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) dismissPalette();
      }}
      onOpenChangeComplete={(next: boolean) => {
        // The panel is told of its close before it leaves the page: a frame later it has.
        if (!next) afterPaint(leftThePage);
      }}
      title={S.commandPalette.title}
      description={S.commandPalette.placeholder.all}
      // A search overlay: a plain field over a hairline.
      variant="search"
      // The kit's command dialog gives the panel its motion: a fade on effects.fast both ways,
      // with no scale or travel, and only a fade under reduced motion.
      className="top-[max(1rem,12dvh)] max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-none gap-0 [--scroll-hint-gap:0px] [--scroll-hint-pad:0px] sm:max-w-[53rem]"
    >
      {open ? panel : shown}
    </CommandDialog>
  );
}

/** What the results tell the field above them: the keys there act on these. */
interface PanelLink {
  tabs: readonly PaletteTab[];
  run: (item: PaletteItem, second: boolean) => void;
  /** What Enter does with no row to open: a tab without finds leads to All. */
  instead: (() => void) | undefined;
  /** Whether there is a first row is known: no answer still on its way can bring one. */
  certain: boolean;
}

/** What the results answer: the field's text and tab, a frame behind them. */
interface Asked {
  text: string;
  tab: PaletteTab;
  /** The panel is up: the heavier sources answer too. */
  ready: boolean;
}

/** What the panel's own parts follow at once, while the results are a frame behind. */
interface PanelNow {
  tab: PaletteTab;
  onTab: (tab: PaletteTab) => void;
  picker: ReactNode;
}
const PanelNowContext = createContext<PanelNow>({
  tab: "all",
  onTab: () => undefined,
  picker: null,
});

/** Never asked yet: a source of a tab the reader has not opened. */
const IDLE: PaletteQuery = {
  text: "",
  tab: "all",
  place: { projectId: null, machine: "all" },
  ready: false,
};

/** The list's box, the same before its rows are there: the panel never changes size. */
const LIST_BOX = "h-[min(26rem,calc(100dvh-16rem))] overflow-x-hidden overflow-y-auto no-scrollbar";
/*
 * One left edge for all that is read down the panel: 1.25rem in for headings, the meta row and the
 * marks, 3.125rem for the words beside a mark. A box around a mark or a tab's name starts further
 * out by the room it keeps inside.
 */
const FIELD_BOX = "flex h-12 shrink-0 items-center gap-3 border-b border-border ps-4.5 pe-5";
// Under a finger what can be pressed is 44 pixels high, at every text size.
const META_BOX =
  "flex min-h-10 items-center gap-3 px-5 py-1.5 text-xs text-muted-foreground pointer-coarse:min-h-[max(2.75rem,44px)] pointer-coarse:py-0";
const FOOT_BOX =
  "flex h-12 items-center gap-3 border-t border-border ps-2.5 pe-5 pointer-coarse:h-[max(3.25rem,52px)]";

/** Held for a chord, they say nothing on their own. */
const MODIFIERS: ReadonlySet<string> = new Set(["Shift", "Control", "Alt", "Meta"]);

/**
 * Whether what an input method is composing is already what is meant. Mostly it is not: letters on
 * their way to a word (`tie zhi`), or half of one. Hangul is, and its last syllable stays open
 * until the next key. On Android keyboards compose plain words too, so nothing tells those apart.
 */
const meantAsComposed = (data: string | null): boolean =>
  /^\p{Script=Hangul}+$/u.test(data ?? "") || /Android/.test(navigator.userAgent);

/** The keys that move the highlight. */
const MOVES: Readonly<Record<string, PaletteMove>> = {
  ArrowDown: "next",
  ArrowUp: "previous",
  PageDown: "pageDown",
  PageUp: "pageUp",
  Home: "first",
  End: "last",
};

function PalettePanel({
  sources,
  place,
  placePicker,
  userId,
  initialTab,
  initialQuery,
  onResultsCommit,
}: PaletteDialogProps & { initialTab: PaletteTab; initialQuery: string }) {
  /** The tabs that have a source; All only when more than one does. */
  const allTabs = useMemo(() => {
    const present = new Set(sources.map((s) => s.tab));
    return PALETTE_TABS.filter((t) => (t === "all" ? present.size > 1 : present.has(t)));
  }, [sources]);
  const [tab, setTab] = useState<PaletteTab>(() =>
    allTabs.includes(initialTab) ? initialTab : (allTabs[0] ?? "all"),
  );
  const [text, setText] = useState(initialQuery);
  const [placeOpen, setPlaceOpen] = useState(false);
  const wide = useWindowAtLeast(WIDE_PX);
  const roomy = useWindowAtLeast(Math.max(WIDE_PX, PLACEHOLDER_REM * pixelsPerRem()));
  const inputRef = useRef<HTMLInputElement | null>(null);
  const list = useRef<PaletteListHandle | null>(null);
  const link = useRef<PanelLink | null>(null);
  const listId = useId();

  // -- What the results answer ------------------------------------------------------------------

  /** Null in the panel's first frame, which is the field alone. */
  const [asked, setAsked] = useState<Asked | null>(null);
  /**
   * What the field said before the word an input method is composing. Until that word is confirmed
   * the results go on answering this, whatever asks them.
   */
  const before = useRef<string | null>(null);
  /** What the field and the tabs say now, and what the results were last asked. */
  const now = useRef({ text, tab });
  now.current = { text: before.current ?? text, tab };
  const answered = useRef<Asked | null>(null);
  const waiting = useRef<(() => void) | null>(null);

  const ask = useCallback((ready: boolean) => {
    waiting.current?.();
    waiting.current = null;
    const next = { ...now.current, ready: ready || answered.current?.ready === true };
    answered.current = next;
    flushSync(() => setAsked(next));
  }, []);
  /** The results answer what is typed once this frame is drawn. */
  const askSoon = useCallback(() => {
    waiting.current?.();
    waiting.current = afterPaint(() => ask(false));
  }, [ask]);
  /** Whether what the list still has to write is for nothing: results are due, or it closes. */
  const due = useCallback(() => waiting.current !== null || !paletteState().open, []);
  /**
   * A key acts on the list: it must be the list of what is typed, whatever the frame costs.
   * Returns whether the key was ahead of the list on screen.
   */
  const catchUp = (): boolean => {
    const last = answered.current;
    const current = now.current;
    if (last !== null && last.text === current.text && last.tab === current.tab) return false;
    ask(current.text !== "");
    return true;
  };

  /**
   * An Enter pressed before there was a row it could mean. It opens the first row of what is typed
   * once that is lit and has been drawn, whatever other sources still owe: a row on the screen
   * keeps its place, and it is what opens. While there is none, each answer is looked at again.
   * Whatever the reader does next calls it off: typing on, another key, a press of the pointer,
   * closing.
   */
  const early = useRef<{ second: boolean } | null>(null);
  const openEarly = useCallback(() => {
    const press = early.current;
    if (press === null) return;
    let lit: string | undefined;
    let stop: () => void;
    const open = () => {
      if (early.current !== press) return;
      const item = paletteState().open ? list.current?.first() : null;
      if (item === null && link.current?.certain !== true) return;
      // Lit in a frame to come, or since the last one was drawn.
      if (item === undefined || (item !== null && item.id !== lit)) {
        lit = item?.id;
        stop = afterPaint(open);
        return;
      }
      early.current = null;
      if (item !== null) link.current?.run(item, press.second && item.secondary !== undefined);
    };
    stop = afterPaint(open);
    return () => stop();
  }, []);
  /** What keeps its place. */
  const standing = useCallback((key: string) => list.current?.standing(key), []);
  useEffect(() => {
    const callOff = () => {
      early.current = null;
    };
    document.addEventListener("pointerdown", callOff, true);
    return () => document.removeEventListener("pointerdown", callOff, true);
  }, []);
  // The field paints first. The frame after it is the dialog's own, which starts its motion there;
  // then the list, then the heavier sources join it.
  useEffect(() => {
    let stop = afterPaint(() => {
      stop = afterPaint(() => {
        if (answered.current === null) ask(false);
        stop = afterPaint(() => ask(true));
      });
    });
    return () => {
      stop();
      waiting.current?.();
    };
  }, [ask]);

  const query = useMemo<PaletteQuery | null>(
    () => (asked === null ? null : { ...asked, text: asked.text.trim(), place }),
    [asked, place],
  );

  // -- The field --------------------------------------------------------------------------------

  const focusField = useCallback(() => inputRef.current?.focus(), []);
  useLayoutEffect(() => hostPaletteField(focusField), [focusField]);

  const go = useCallback(
    (next: { tab?: PaletteTab; text?: string }) => {
      early.current = null;
      if (next.tab !== undefined) setTab(next.tab);
      if (next.text !== undefined) {
        before.current = null;
        // The field may say it already: then no render follows to tell.
        now.current = { ...now.current, text: next.text };
        setText(next.text);
      }
      askSoon();
    },
    [askSoon],
  );

  const search = (value: string) => {
    const from = before.current ?? text;
    const scoped = PREFIXES[value.charAt(0)];
    if (scoped !== undefined && from === "" && (link.current?.tabs ?? allTabs).includes(scoped))
      go({ tab: scoped, text: value.slice(1) });
    else go({ text: value });
  };
  const onValueChange = (value: string, typed: InputEvent) => {
    early.current = null;
    if (typed.isComposing && !meantAsComposed(typed.data)) {
      before.current ??= text;
      setText(value);
    } else search(value);
  };

  const cycle = (step: 1 | -1) => {
    const tabs = link.current?.tabs ?? allTabs;
    if (tabs.length < 2) return;
    const at = tabs.indexOf(now.current.tab);
    go({ tab: tabs[(at + step + tabs.length) % tabs.length]! });
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" && !MODIFIERS.has(event.key)) early.current = null;
    // An input method is choosing its characters: its keys are its own.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const mod = commandKeyHeld(event);
    const plain = !mod && !event.altKey;
    const take = () => {
      event.preventDefault();
      // The dialog looks for its first and last control on a Tab it hears.
      event.stopPropagation();
    };
    if (event.key === "Tab" && plain) {
      take();
      cycle(event.shiftKey ? -1 : 1);
    } else if (
      (event.key === "ArrowLeft" || event.key === "ArrowRight") &&
      text === "" &&
      plain &&
      !event.shiftKey
    ) {
      take();
      cycle(event.key === "ArrowLeft" ? -1 : 1);
    } else if (event.key === "Enter") {
      take();
      const second = modHeld(event);
      const lit = list.current?.lit() ?? null;
      const ahead = catchUp();
      const next = list.current?.next() ?? null;
      // What is lit on the page: of this list, or of the last one and lit in this one as well.
      const item =
        lit?.answers === true && !ahead ? lit.item : lit?.item.id === next?.id ? next : null;
      if (item !== null) link.current?.run(item, second && item.secondary !== undefined);
      else if (next === null && link.current?.certain === true) link.current.instead?.();
      else if (!event.repeat) {
        early.current = { second };
        openEarly();
      }
    } else if (
      event.key === "Backspace" &&
      text === "" &&
      tab !== "all" &&
      (link.current?.tabs ?? allTabs).includes("all")
    ) {
      take();
      go({ tab: "all" });
    } else if (event.key === "ArrowDown" && event.altKey && placePicker !== undefined) {
      take();
      setPlaceOpen(true);
    } else {
      const move = MOVES[event.key];
      if (move === undefined || event.shiftKey) return;
      take();
      catchUp();
      list.current?.move(
        event.altKey && move === "next"
          ? "nextSection"
          : event.altKey && move === "previous"
            ? "previousSection"
            : mod && move === "next"
              ? "last"
              : mod && move === "previous"
                ? "first"
                : move,
      );
    }
  };

  // The highlight moves without a render: what names it is written in place as it does.
  const onLit = useCallback((lit: { id: string; item: PaletteItem } | null) => {
    const field = inputRef.current;
    if (lit === null) field?.removeAttribute("aria-activedescendant");
    else field?.setAttribute("aria-activedescendant", lit.id);
    const hints = field?.closest("[role=dialog]")?.querySelector("[data-palette-hints]");
    const second = hints?.querySelector<HTMLElement>("[data-palette-secondary]");
    if (!hints || !second) return;
    const label = lit?.item.secondary?.label ?? "";
    second.hidden = label === "";
    const words = second.querySelector("[data-palette-secondary-label]");
    if (words !== null && words.textContent !== label) words.textContent = label;
  }, []);

  const picker = useMemo(
    () =>
      placePicker?.render({
        open: placeOpen,
        onOpenChange: (open) => {
          early.current = null;
          setPlaceOpen(open);
          // The menu took the focus: it goes back where the keys are read.
          if (!open) requestAnimationFrame(focusField);
        },
      }),
    [placePicker, placeOpen, focusField],
  );
  const panelNow = useMemo<PanelNow>(
    () => ({ tab, onTab: (next) => go({ tab: next }), picker }),
    [tab, go, picker],
  );

  /** The one live region: it outlives the results, which mount after the panel. */
  const live = useRef<HTMLDivElement | null>(null);

  return (
    <PanelNowContext value={panelNow}>
      <div className={FIELD_BOX}>
        <span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground">
          <SearchIcon aria-hidden size={18} strokeWidth={1.5} trigger="none" />
        </span>
        {/* ui-allow raw-control: the kit's CommandInput keeps cmdk's text and highlight; the panel has its own */}
        {/* ui-allow focus-hidden: the palette's one stop, focused for as long as it is open; the caret is in it */}
        <input
          ref={inputRef}
          // The kit's search dialog opens on the field it finds by this name.
          cmdk-input=""
          value={text}
          onChange={(event) => onValueChange(event.target.value, event.nativeEvent as InputEvent)}
          onCompositionEnd={(event) => {
            if (before.current !== null) search(event.currentTarget.value);
          }}
          onKeyDown={onKeyDown}
          type="text"
          // Names the lit one of palette-rows.tsx's rows, which are not all mounted
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-autocomplete="list"
          aria-label={S.commandPalette.title}
          // The filter tabs move with these while the caret stays here.
          aria-keyshortcuts="Tab Shift+Tab"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder={
            (roomy ? S.commandPalette.placeholder : S.commandPalette.placeholderShort)[tab]
          }
          className="h-full min-w-0 flex-1 bg-transparent text-sm outline-hidden placeholder:text-muted-foreground"
        />
      </div>
      <div ref={live} role="status" aria-live="polite" aria-atomic="true" className="sr-only" />
      {query === null ? (
        <>
          <div className={META_BOX} />
          <div className={LIST_BOX} />
          <div className={FOOT_BOX} />
        </>
      ) : (
        // One instance for a set of sources: each runs as a hook in its render, in a fixed order.
        <PaletteResults
          key={sources.map(sourceKey).join(",")}
          sources={sources}
          allTabs={allTabs}
          query={query}
          userId={userId}
          listId={listId}
          list={list}
          link={link}
          live={live}
          wide={wide}
          due={due}
          onGo={go}
          onLit={onLit}
          standing={standing}
          onDrawn={openEarly}
          onCommit={onResultsCommit}
        />
      )}
    </PanelNowContext>
  );
}

/** Runs every source's hook: those of the tab with its query, the others with the last one they had. */
function useAnswers(
  sources: readonly PaletteSource[],
  query: PaletteQuery,
): ReadonlyMap<string, PaletteSourceResult> {
  const last = useRef(new Map<string, PaletteQuery>());
  const answers = new Map<string, PaletteSourceResult>();
  for (const source of sources) {
    const asked =
      (query.tab === "all" || source.tab === query.tab) &&
      !(source.recentOnly === true && query.text !== "");
    if (asked) last.current.set(source.id, query);
    // A hook, called once per source in a fixed order: the key above starts a new instance
    // whenever the set of sources changes.
    const answer = source.use;
    const result = answer(asked ? query : (last.current.get(source.id) ?? IDLE));
    if (!asked) continue;
    // A deferred source shows no rows before the panel is ready, whatever it answers; it may
    // still say it has things to find.
    answers.set(
      source.id,
      source.defer === true && !query.ready
        ? { items: NO_ITEMS, ...(result.available === true ? { available: true } : {}) }
        : result,
    );
  }
  return answers;
}

/**
 * The sources without what one before them lists already, by its id or by the place it opens: a row
 * stands in one group, and a place is offered once (the app Models, not also Settings' row for its
 * page). A row that is on the page already (`standing`) stays, whichever group finds its place later.
 */
function listedOnce(
  sources: readonly SourceRows[],
  perSource: number,
  standing: readonly PaletteItem[],
): SourceRows[] {
  const taken = new Set<string>();
  const stands = new Set(standing.map((item) => item.id));
  const places = new Set(standing.flatMap((item) => item.place ?? []));
  return sources.map((source) => {
    const items = source.items.filter(
      ({ id, place }) =>
        !taken.has(id) && (place === undefined || stands.has(id) || !places.has(place)),
    );
    const own = items.length === source.items.length ? source : { ...source, items };
    for (const item of listedOf(own, perSource)) {
      taken.add(item.id);
      if (item.place !== undefined) places.add(item.place);
    }
    return own;
  });
}

/**
 * The meta row, the list and the foot, with every source run in this one render: an answer is a
 * render of this component and nothing above it.
 */
const PaletteResults = memo(function PaletteResults({
  sources: unordered,
  allTabs,
  query,
  userId,
  listId,
  list,
  link,
  live,
  wide,
  due,
  onGo,
  onLit,
  standing,
  onDrawn,
  onCommit,
}: {
  sources: readonly PaletteSource[];
  allTabs: readonly PaletteTab[];
  query: PaletteQuery;
  userId: string | null;
  listId: string;
  list: React.RefObject<PaletteListHandle | null>;
  link: React.RefObject<PanelLink | null>;
  live: React.RefObject<HTMLDivElement | null>;
  wide: boolean;
  /** Whether other results than these are due in this frame. */
  due: () => boolean;
  onGo: (next: { tab?: PaletteTab; text?: string }) => void;
  onLit: (lit: { id: string; item: PaletteItem } | null) => void;
  /** The entries on the page for the view with this key: they keep their place in the next one. */
  standing: (key: string) => readonly PaletteEntry[] | undefined;
  /** These results are in the page. Returns the way to call off what it started. */
  onDrawn: () => (() => void) | undefined;
  onCommit?: (() => void) | undefined;
}) {
  const { tab, text } = query;
  const finger = useCoarsePointer();
  const sources = useMemo(() => [...unordered].sort((a, b) => a.order - b.order), [unordered]);
  const answers = useAnswers(sources, query);
  /** The sources that answered at all, and those that showed they have something to find. */
  const [seen] = useState(() => ({ answered: new Set<string>(), withData: new Set<string>() }));
  for (const [id, result] of answers) {
    // Nothing found for a word does not say there is nothing: only an empty field asks for that.
    // Nor does a source that waits for the panel say so before it is ready.
    if (text === "" && query.ready && result.pending !== true) seen.answered.add(id);
    if (result.items.length > 0 || result.available === true) seen.withData.add(id);
  }
  const [recentQueries, setRecentQueries] = useState(() => readRecentQueries(userId));

  // A tab is offered while one of its sources has data, or has not answered yet; the tab on
  // screen always stays. A source that answered with nothing (no workspace folder yet) is not.
  const tabs = allTabs.filter(
    (t) =>
      t === "all" ||
      t === tab ||
      sources.some((s) => s.tab === t && (seen.withData.has(s.id) || !seen.answered.has(s.id))),
  );
  const recent = text === "";
  const perSource = tab === "all" ? (recent ? ALL_RECENT_ROWS : ALL_RESULT_ROWS) : TAB_ROWS;
  const active = sources.filter((s) => answers.has(s.id));
  const placeKey = `${query.place.projectId ?? ""}\n${query.place.machine ?? ""}`;
  const key = `${tab}\n${placeKey}\n${text}`;
  // On the page they are what the reader sees: read as this list is made, never kept.
  const stood = standing(key) ?? [];
  const starting = recent ? active.find((s) => s.starts === true) : undefined;
  // With nothing typed the source the highlight starts on says which row that is; without one of
  // those on this tab, the first row is known once no group before it can still bring any.
  const leads = () => {
    for (const s of starting === undefined ? active : [starting]) {
      const { items, pending: due } = answers.get(s.id)!;
      if (items.length > 0) return true;
      if (due === true || (s.defer === true && !query.ready)) return false;
    }
    return query.ready;
  };
  // Until then none is listed: a group that came before those on the page would push them down.
  const held = recent && query.ready && stood.length === 0 && !leads();
  const pending = active.some((s) => answers.get(s.id)!.pending === true);
  const rowRem = rowHeight(finger, pixelsPerRem());
  const stoodRows = stood.filter((entry) => entry.kind === "row");
  const once = listedOnce(
    active.map((s) => {
      const { items, of = 0 } = answers.get(s.id)!;
      const heading =
        of > items.length ? S.commandPalette.headings.ofMany(s.heading(), of) : s.heading();
      const later = s.laterHeading?.();
      return {
        id: s.id,
        heading,
        items,
        whole: s.recentOnly === true,
        ...(later !== undefined ? { later } : {}),
      };
    }),
    perSource,
    stoodRows.map((row) => row.item),
  );
  const arranged = arrangeSections(once, text, {
    perSource,
    others: S.commandPalette.headings.others,
    // What it leaves free belongs to the sources that have yet to answer.
    ...(pending ? {} : { room: rowsIn(list.current?.height() ?? FULL_ROOM_REM, rowRem) }),
    standing: stoodRows.map((row) => ({ section: row.section, id: row.item.id })),
  });
  const sections = held ? [] : arranged;
  const listed = sections.reduce((n, s) => n + s.items.length, 0);
  // What the count says. A few of everything while nothing is typed on All: those listed.
  // Anywhere else, what there is, and that there may be more while a source cannot tell.
  let total = listed;
  let more = false;
  if (!recent || tab !== "all") {
    total = 0;
    for (const { total: known, more: open, items } of answers.values()) {
      total += known ?? items.length;
      more ||= open === true;
    }
    // A place two groups found is one find. (Of an item two of them have, one says so in its `total`.)
    for (const { id, items } of once)
      for (const item of answers.get(id)!.items)
        if (item.place !== undefined && !items.includes(item)) total -= 1;
    more ||= pending;
  }

  const entries: PaletteEntry[] = [];
  const queries = recent && tab === "all" && !held ? recentQueries.slice(0, RECENT_QUERY_ROWS) : [];
  // Headings tell the groups apart; a tab that shows one group says what it is in its own name.
  // Where a second group may still come the first has its heading from the start, and one that
  // stands without stays so: a heading that joined it later would push the rows down.
  const headed =
    sections.length + (queries.length > 0 ? 1 : 0) > 1 ||
    (active.length > 1 && (tab === "all" || !recent));
  const forget = (q?: string) => {
    forgetQuery(userId, q);
    setRecentQueries(readRecentQueries(userId));
  };
  const listQueries = () => {
    if (queries.length === 0) return;
    entries.push({
      kind: "heading",
      id: RECENT_QUERIES,
      label: S.commandPalette.headings.recentQueries,
      action: {
        label: S.commandPalette.clear,
        run: () => forget(),
      },
    });
    for (const q of queries)
      entries.push({
        kind: "row",
        section: RECENT_QUERIES,
        item: {
          id: `recent-query:${q}`,
          title: q,
          icon: RECENT_QUERY_MARK,
          staysOpen: true,
          run: () => onGo({ text: q }),
          secondary: { label: S.commandPalette.forgetQuery, run: () => forget(q) },
        },
      });
  };
  // Under the first group: what is most often opened stays at the top, a press of Enter away. Once
  // they stand on the page, under the groups that stand above them.
  const sectionsStood = stood.flatMap((e) => (e.kind === "row" ? [e.section] : []));
  const queriesAt = sectionsStood.indexOf(RECENT_QUERIES);
  const over = new Set(sectionsStood.slice(0, Math.max(0, queriesAt)));
  const groupsOver = queriesAt === -1 ? 1 : sections.filter((s) => over.has(s.id)).length;
  sections.forEach((section, i) => {
    if (i === groupsOver) listQueries();
    const own = sources.find((s) => s.id === section.source);
    const answer = own && answers.get(own.id);
    const there = answer?.total ?? answer?.items.length ?? 0;
    // On All a group lists the best few of its finds: its heading leads to the others.
    const rest =
      !recent &&
      tab === "all" &&
      own !== undefined &&
      there > Math.max(perSource, section.items.length);
    const first = entries.length === 0 ? stood[0] : undefined;
    if (first === undefined ? headed || rest : first.kind === "heading")
      entries.push({
        kind: "heading",
        id: section.id,
        label: section.heading,
        ...(rest
          ? {
              action: {
                label: S.commandPalette.showAll(`${there}${answer?.more === true ? "+" : ""}`),
                run: () => onGo({ tab: own.tab }),
              },
            }
          : {}),
      });
    for (const item of section.items) entries.push({ kind: "row", section: section.id, item });
  });
  if (sections.length <= groupsOver) listQueries();
  if (tab !== "all" && listed > 0 && (total > listed || (more && listed >= TAB_ROWS)))
    entries.push({
      kind: "note",
      text: recent ? S.commandPalette.latestListed(listed) : S.commandPalette.firstListed(listed),
    });
  const from = starting && answers.get(starting.id)!;
  const startId = from?.start ?? from?.items[0]?.id;
  const view = layOut(key, text, entries, startId, rowRem);

  const run = (item: PaletteItem, second: boolean) => {
    const act = second && item.secondary !== undefined ? item.secondary.run : item.run;
    if (item.staysOpen !== true) {
      if (!recent) rememberQuery(userId, text);
      // Close first: an action may open an overlay of its own, or open the palette again.
      closePalette();
    }
    act();
  };
  const searchAll =
    !recent && tab !== "all" && !pending && view.rows.length === 0 && tabs.includes("all")
      ? () => onGo({ tab: "all" })
      : undefined;
  // Some of it could not be asked for: that is not "nothing found", nor is what is found all.
  const failures = [...answers.values()].flatMap((a) => (a.retry === undefined ? [] : [a.retry]));
  const unfinished = failures.length > 0 && !pending;
  const again =
    unfinished && view.rows.length === 0 ? () => failures.forEach((retry) => retry()) : undefined;
  // Nothing found yet with a source that cannot tell: "0+" says nothing the empty list does not.
  const untold = total === 0 && more;
  const says =
    again !== undefined
      ? S.commandPalette.unfinished
      : untold
        ? S.commandPalette.noResults
        : S.commandPalette.count(total, more);
  const heard =
    unfinished && again === undefined ? `${S.commandPalette.unfinished}, ${says}` : says;
  // Whether something is found is known once all have answered.
  const certain = recent ? leads() : query.ready && !pending;
  link.current = { tabs, run, instead: again ?? searchAll, certain };
  useEffect(onDrawn);

  // Each commit of these results, for a listener that counts them (a test).
  useEffect(() => {
    onCommit?.();
  });

  // What a screen reader hears: the tab's name and its count as a tab opens, the count alone
  // once typing pauses. Written straight into the panel's one live region.
  useEffect(() => {
    const region = live.current;
    if (region === null) return;
    if (pending) {
      if (listed > 0) return;
      const timer = setTimeout(() => {
        region.textContent = S.commandPalette.searching;
      }, ANNOUNCE_DELAY_MS);
      return () => clearTimeout(timer);
    }
    // The region remembers the tab it last named, across the results it outlives.
    if (region.dataset.tab !== tab) {
      region.dataset.tab = tab;
      region.textContent = `${S.commandPalette.tabs[tab]}, ${heard}`;
      return;
    }
    const timer = setTimeout(() => {
      region.textContent = heard;
    }, ANNOUNCE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [live, tab, heard, pending, listed]);

  // As the panel starts to close its results stay as they are: what was chosen may lead to another
  // Project, and the sources, which still run while it fades, then answer for that one.
  const shown = useRef<ReactNode>(null);
  if (!paletteState().open && shown.current !== null) return shown.current;
  return (shown.current = (
    <>
      <div data-palette-meta="" className={META_BOX}>
        {/* Where all three have no room beside each other the place gives way first, down to its
            mark, then this; the count is always whole. */}
        <span className="min-w-0 grow truncate font-medium text-foreground">
          {unfinished
            ? S.commandPalette.unfinished
            : recent
              ? S.commandPalette.listed[tab]
              : S.commandPalette.results}
        </span>
        <PlaceSlot />
        {/* Room for the longest it mostly says: the place beside it keeps still. */}
        <span
          data-palette-count=""
          className="min-w-max shrink-999 basis-18 text-end whitespace-nowrap tabular-nums"
        >
          {pending && total === 0 ? S.commandPalette.searching : untold ? "" : says}
        </span>
      </div>
      <PaletteRows
        ref={list}
        id={listId}
        label={S.commandPalette.title}
        view={view}
        place={placeKey}
        waits={!query.ready}
        superseded={due}
        wide={wide}
        describe={(section) => `${listId}-in-${section}`}
        onLit={onLit}
        onRun={(item, event) => run(item, modHeld(event) && item.secondary !== undefined)}
        empty={
          <PaletteEmpty
            pending={pending}
            headed={headed}
            rowRem={rowRem}
            recent={recent}
            tab={tab}
            onSearchAll={searchAll}
            onRetry={again}
          />
        }
        className={LIST_BOX}
      />
      {/* Each section's name, for the rows to be described by: its heading may be scrolled away. */}
      <div hidden>
        {[...new Set(entries.map((e) => (e.kind === "row" ? e.section : "")))].map((section) => (
          <span key={section} id={`${listId}-in-${section}`}>
            {section === RECENT_QUERIES
              ? S.commandPalette.headings.recentQueries
              : sections.find((s) => s.id === section)?.heading}
          </span>
        ))}
      </div>
      <PaletteFoot tabs={tabs} wide={wide} waits={!query.ready} idle={view.rows.length === 0} />
    </>
  ));
});

/** From here on the panel stands at its full width; under it, a phone's or a narrow window's. */
const WIDE_PX = 640;
/**
 * What the longest placeholder takes, with the panel around it. A field with the caret in it cuts
 * a longer one in the middle of a letter: it can say "…" only once the caret has left.
 */
const PLACEHOLDER_REM = 38;

function useWindowAtLeast(px: number): boolean {
  const query = `(min-width: ${px}px)`;
  const subscribe = useCallback(
    (changed: () => void) => {
      const media = window.matchMedia?.(query);
      media?.addEventListener("change", changed);
      return () => media?.removeEventListener("change", changed);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia?.(query).matches ?? true);
}

/** The text size, a style of the root itself (penguin-kit/boot): to read it asks for no style pass. */
const pixelsPerRem = (): number => parseFloat(document.documentElement.style.fontSize) || 16;

/** Where the search looks, as the host draws it. */
function PlaceSlot() {
  return useContext(PanelNowContext).picker;
}

/** The filter tabs, and the keys that act on them and on the lit row. */
function PaletteFoot({
  tabs,
  wide,
  waits,
  idle,
}: {
  tabs: readonly PaletteTab[];
  wide: boolean;
  /** No rows for the arrows and Enter. */
  idle: boolean;
  /** The panel is still opening: the tabs come in a frame of their own, after the sources. */
  waits: boolean;
}) {
  const [here, setHere] = useState(false);
  useLayoutEffect(() => {
    if (waits) return;
    return afterPaint(() => flushSync(() => setHere(true)));
  }, [waits]);
  return here ? <PaletteTabs tabs={tabs} wide={wide} idle={idle} /> : <div className={FOOT_BOX} />;
}

function PaletteTabs({
  tabs,
  wide,
  idle,
}: {
  tabs: readonly PaletteTab[];
  wide: boolean;
  idle: boolean;
}) {
  const { tab, onTab } = useContext(PanelNowContext);
  const strip = useScrollFade<HTMLDivElement>("x");
  // On a phone the strip is wider than the panel: the tab switched to comes into sight, with a
  // part of the next one, so the strip still says that it goes on.
  useEffect(() => {
    const box = wide ? null : strip.current;
    const pressed = box?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (!box || !pressed || box.scrollWidth <= box.clientWidth) return;
    const beside = box.clientWidth / 5;
    const { offsetLeft: start, offsetWidth: width } = pressed;
    const least = start + width + beside - box.clientWidth;
    const most = start - beside;
    if (box.scrollLeft < least || box.scrollLeft > most) {
      const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      box.scrollTo({
        left: Math.min(most, Math.max(least, box.scrollLeft)),
        behavior: still ? "auto" : "smooth",
      });
    }
  }, [tab, strip, wide]);
  return (
    <div data-palette-foot="" className={FOOT_BOX}>
      <div ref={strip} className="relative no-scrollbar min-w-0 scroll-fade-x overflow-x-auto">
        {/* Plain toggles, not a Base UI group: the caret stays in the field, so the strip needs
            no roving focus of its own, and the panel opens many times a day. */}
        <div role="group" aria-label={S.commandPalette.tabsLabel} className="flex gap-1">
          {tabs.map((t) => (
            <TabButton key={t} tab={t} pressed={t === tab} onTab={onTab} />
          ))}
        </div>
      </div>
      <FootHints tabs={tabs.length > 1} idle={idle} />
    </div>
  );
}

const TabButton = memo(function TabButton({
  tab,
  pressed,
  onTab,
}: {
  tab: PaletteTab;
  pressed: boolean;
  onTab: (tab: PaletteTab) => void;
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      tabIndex={-1}
      aria-pressed={pressed}
      data-palette-tab=""
      className="font-normal text-muted-foreground aria-pressed:bg-accent aria-pressed:text-foreground pointer-coarse:h-[max(2.75rem,44px)]"
      onClick={() => onTab(tab)}
    >
      {S.commandPalette.tabs[tab]}
    </Button>
  );
});

const ENTER: Chord = { code: "Enter", mod: false, ctrl: false, alt: false, shift: false };
const MOD_ENTER: Chord = { ...ENTER, mod: true };

/**
 * Every key that works now: the tabs' own beside them, Enter and the arrows at the right edge, and
 * left of those "⌘↩ <second action>" while the lit row has one. The panel shows, hides and
 * names that one as the highlight moves; nothing renders here for it, and nothing else moves.
 */
const FootHints = memo(function FootHints({ tabs, idle }: { tabs: boolean; idle: boolean }) {
  // Without rows the keys for them go, and no other hint moves.
  const forRows = idle ? "invisible" : "";
  return (
    <div
      data-palette-hints=""
      className="@container hidden h-6 min-w-0 flex-1 basis-0 text-xs whitespace-nowrap text-muted-foreground sm:block"
      aria-hidden
    >
      {/* It takes the room the tabs leave, one line high and filled from the right. Words too long
          for that room go to a second line, out of sight: a hint is whole or not there, and a tab
          is never cut for one. */}
      <div className="flex h-6 flex-row-reverse flex-wrap content-start gap-x-3 overflow-hidden">
        {/* A line never wraps its first item: this one, which takes no room, lets Enter go too. */}
        <span className="-ml-3 h-6 w-0" />
        <span className={`flex h-6 items-center gap-1 ${forRows}`}>
          <ChordKbd chord={ENTER} />
          <span>{S.commandPalette.keyOpen}</span>
        </span>
        {/* The keys everyone knows make room first for the one they may not. */}
        <span className={`hidden h-6 items-center gap-1 @xs:flex ${forRows}`}>
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd>
          <span>{S.commandPalette.keySelect}</span>
        </span>
        <span className="flex h-6 items-center gap-1" data-palette-secondary="" hidden>
          <ChordKbd chord={MOD_ENTER} />
          <span data-palette-secondary-label="" />
        </span>
        {tabs && (
          <span className="mr-auto flex h-6 items-center gap-1">
            <Kbd>Tab</Kbd>
            <span>{S.commandPalette.keyTabs}</span>
          </span>
        )}
      </div>
    </div>
  );
});

/** Stands where the first find will, in a row's own measures: the find takes its place. */
function StillSearching({ below, rowRem }: { below: number; rowRem: number }) {
  const [long, setLong] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLong(true), SEARCHING_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  if (!long) return null;
  return (
    <p
      data-palette-searching=""
      className="mx-2 flex items-center gap-3 px-2.5 text-sm text-muted-foreground"
      style={{ marginTop: `${LIST_PAD_REM + below}rem`, height: `${rowRem}rem` }}
    >
      <span className="flex size-5 shrink-0 items-center justify-center">
        {/* The panel's one live region says it to a screen reader. */}
        <Spinner role="presentation" aria-label={undefined} aria-hidden />
      </span>
      {S.commandPalette.searching}
    </p>
  );
}

/** No rows: still searching, a search that failed, nothing recent, in this tab, or anywhere. */
function PaletteEmpty({
  pending,
  headed,
  rowRem,
  recent,
  tab,
  onSearchAll,
  onRetry,
}: {
  pending: boolean;
  /** The first group comes with a heading. */
  headed: boolean;
  rowRem: number;
  recent: boolean;
  tab: PaletteTab;
  /** Leads on from a tab without finds. */
  onSearchAll: (() => void) | undefined;
  /** Asks again for what could not be asked for. */
  onRetry: (() => void) | undefined;
}) {
  // "Nothing found" is said once every source has answered, never before the rows one still finds.
  if (pending) return <StillSearching below={headed ? HEADING_REM : 0} rowRem={rowRem} />;
  const words = S.commandPalette;
  const [title, hint] =
    onRetry !== undefined
      ? [words.unfinished, words.unfinishedHint]
      : recent
        ? [words.noRecents, words.noRecentsHint]
        : onSearchAll !== undefined
          ? [words.noResultsInTab(words.tabs[tab]), words.noResultsInTabHint]
          : [words.noResults, words.noResultsHint];
  const [label, act] =
    onRetry !== undefined ? [words.searchAgain, onRetry] : [words.searchAll, onSearchAll];
  return (
    <Empty className="h-full gap-3 py-0">
      <EmptyHeader className="gap-3">
        <EmptyMedia
          variant="icon"
          className="size-12 rounded-xl bg-card text-foreground shadow-2 ring-1 ring-foreground/10"
        >
          <LineIcon icon={SearchIcon} box={20} />
        </EmptyMedia>
        <EmptyTitle className="text-sm">{title}</EmptyTitle>
        <EmptyDescription className="max-w-md text-xs break-keep">{hint}</EmptyDescription>
      </EmptyHeader>
      {act !== undefined && (
        <Button
          variant="outline"
          size="sm"
          tabIndex={-1}
          className="pointer-coarse:h-[max(2.75rem,44px)]"
          onClick={act}
        >
          {label}
        </Button>
      )}
    </Empty>
  );
}
