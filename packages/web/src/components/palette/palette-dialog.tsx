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
 */
import {
  useCallback,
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
import { Command, CommandDialog } from "@prismshadow/penguin-kit";
import { SearchIcon } from "kubai-icons-react/line";
import { S } from "../../lib/strings";
import { commandKeyHeld, modHeld } from "../../lib/shortcuts/mod-held";
import { afterPaint } from "../../lib/palette/frames";
import {
  closePalette,
  dismissPalette,
  hostPaletteField,
  paletteGone,
  paletteState,
  usePaletteState,
} from "../../lib/palette/palette-store";
import type { PaletteMove } from "../../lib/palette/palette-view";
import {
  PALETTE_TABS,
  type PaletteItem,
  type PalettePlace,
  type PaletteQuery,
  type PaletteSource,
  type PaletteTab,
} from "../../lib/palette/palette-types";
import { PaletteResults } from "./palette-results";
import type { PaletteListHandle } from "./palette-rows";
import {
  FIELD_BOX,
  FOOT_BOX,
  LIST_BOX,
  META_BOX,
  PanelNowContext,
  pixelsPerRem,
  type PanelLink,
  type PanelNow,
} from "./palette-shared";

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
        variant="plain"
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
      // A search overlay: its size, and a plain field over a hairline.
      variant="search"
      // The kit's command dialog gives the panel its motion: a fade on effects.fast both ways,
      // with no scale or travel, and only a fade under reduced motion.
    >
      {open ? panel : shown}
    </CommandDialog>
  );
}

/** What the results answer: the field's text and tab, a frame behind them. */
interface Asked {
  text: string;
  tab: PaletteTab;
  /** The panel is up: the heavier sources answer too. */
  ready: boolean;
}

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
