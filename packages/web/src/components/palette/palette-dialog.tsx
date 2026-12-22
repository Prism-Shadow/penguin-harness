/**
 * The search palette's panel: a field, a meta row (what the list shows, where it searches, the
 * keys, the count), the results grouped by source, and the filter tabs along the foot.
 *
 * The kit's Command (cmdk) is the mechanism: the field is the combobox, the list its listbox, and
 * the highlighted row is announced through `aria-activedescendant` while focus stays in the field.
 * The panel adds the keys on top of it — Tab and Shift+Tab (or ← → in an empty field) switch the
 * filter tab, ⌘Enter runs the highlighted row's second action, Backspace in an empty field leaves
 * a tab for All — and the scope prefixes: `>` commands, `@` Agents, `#` conversations.
 *
 * Each source is a hook, run inside the results' own render (keyed by the set of sources on
 * screen), so a keystroke or an arriving answer draws the panel once, and a source that answers
 * at once paints with the field. The list area has a fixed height: rows that arrive later fill it
 * without moving the panel, and an async source keeps its last rows until the next answer
 * replaces them. Only a screenful of rows is drawn.
 */
import {
  Fragment,
  startTransition,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  ReactNode,
} from "react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
  CommandDialog,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Button,
  Kbd,
} from "@prismshadow/penguin-kit";
import { HistoryIcon, SearchIcon, XIcon } from "kubai-icons-react/line";
import { LineIcon } from "../ui/group-list";
import { S } from "../../lib/strings";
import { currentPlatform } from "../../lib/shortcuts/platform";
import { commandKeyHeld, modHeld } from "../../lib/shortcuts/mod-held";
import { matchRanges } from "../../lib/palette/palette-match";
import { closePalette, paletteTrigger, usePaletteState } from "../../lib/palette/palette-store";
import {
  clearRecentQueries,
  readRecentQueries,
  rememberQuery,
} from "../../lib/palette/recent-queries";
import {
  PALETTE_TABS,
  type PaletteItem,
  type PalettePlace,
  type PaletteQuery,
  type PaletteSource,
  type PaletteSourceResult,
  type PaletteTab,
} from "../../lib/palette/palette-types";

/** Rows per group: a few of each source in All, the whole answer (to a bound) on a source's own tab. */
const ALL_RECENT_ROWS = 3;
const ALL_RESULT_ROWS = 5;
const TAB_ROWS = 50;
/** Rows drawn at a time: a little more than the list area holds. */
const ROW_STEP = 14;
/**
 * Rows drawn in the panel's first frame: what the field's first glance needs. The rest of the
 * screenful follows in the next frame, with the heavier sources, so opening costs no more than
 * the old palette's short list did.
 */
const FIRST_FRAME_ROWS = ROW_STEP;
/** How long typing pauses before the new count is announced. */
const ANNOUNCE_DELAY_MS = 600;

const NO_ITEMS: readonly PaletteItem[] = [];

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

/** The scope prefixes, typed as the field's first character. */
const PREFIXES: Readonly<Record<string, PaletteTab>> = {
  ">": "commands",
  "@": "agents",
  "#": "conversations",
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

/** The panel, mounted by a host; it draws nothing while the palette is closed. */
export function PaletteDialog(props: PaletteDialogProps) {
  const state = usePaletteState();
  return (
    <CommandDialog
      open={state.open}
      onOpenChange={(next) => {
        if (!next) closePalette();
      }}
      onOpenChangeComplete={(open: boolean) => {
        // Closed with nothing else taking focus (Escape, the scrim): back to where it was.
        if (open || (document.activeElement !== null && document.activeElement !== document.body))
          return;
        paletteTrigger()?.focus();
      }}
      title={S.commandPalette.title}
      description={S.commandPalette.placeholder.all}
      // A search overlay: a plain field over a hairline, and a scrim that softly blurs the app.
      variant="search"
      // The kit's command dialog gives the panel its motion: a fade on effects.fast both ways,
      // with no scale or travel, and only a fade under reduced motion.
      className="top-[max(1rem,12dvh)] max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-none gap-0 [--scroll-hint-gap:0px] [--scroll-hint-pad:0px] sm:max-w-[53rem]"
    >
      {/* Keyed by the opening: each one starts over on the tab and text it asked for. */}
      <Command
        key={state.opening}
        shouldFilter={false}
        loop
        // cmdk's Ctrl+J/K/N/P would take Ctrl+K (the palette's own close off macOS) and move the
        // highlight instead; the arrows already move it.
        vimBindings={false}
        label={S.commandPalette.title}
        onMouseDown={keepCaret}
        // The kit's root fills its box; here it is the panel's whole height, laid out by its parts.
        className="h-auto! min-h-0 bg-transparent"
      >
        <PalettePanel
          {...props}
          initialTab={state.tab}
          initialQuery={state.query}
          focusRequest={state.focus}
        />
      </Command>
    </CommandDialog>
  );
}

/** What the results tell the field above them: the keys there act on these. */
interface PanelLink {
  tabs: readonly PaletteTab[];
  rows: ReadonlyMap<string, PaletteItem>;
  run: (item: PaletteItem, second: boolean) => void;
  more: () => void;
}

/** The highlighted row, read off cmdk's own marks (cmdk owns the highlight). */
function highlightedRow(root: Element | null): Element | null {
  return root?.querySelector("[cmdk-item][data-selected=true]") ?? null;
}

function PalettePanel({
  sources,
  place,
  placePicker,
  userId,
  initialTab,
  initialQuery,
  focusRequest,
  onResultsCommit,
}: PaletteDialogProps & { initialTab: PaletteTab; initialQuery: string; focusRequest: number }) {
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
  const inputRef = useRef<HTMLInputElement | null>(null);
  /** The sources that answered at all, and those that showed they have something to find. */
  const seen = useRef({ answered: new Set<string>(), withData: new Set<string>() });
  const link = useRef<PanelLink | null>(null);
  /** The reader moved the highlight since the text or the tab last changed. */
  const moved = useRef(false);

  // cmdk owns the highlight (the arrow keys, the pointer, the first row after each search). The
  // panel only reads it, off the DOM, so following it renders nothing: cmdk 1.1 leaves the field's
  // aria-activedescendant empty when the highlight moves without the field's own keys (the first
  // row after a search), and the field names the highlighted row here.
  useLayoutEffect(() => {
    const root = inputRef.current?.closest<HTMLElement>("[cmdk-root]") ?? null;
    if (root === null) return;
    const read = () => {
      const row = highlightedRow(root);
      const field = inputRef.current;
      if (row?.id) field?.setAttribute("aria-activedescendant", row.id);
      else field?.removeAttribute("aria-activedescendant");
      // The foot's "⌘Enter <second action>" follows the highlight, written in place: following
      // the arrow keys renders nothing.
      const id = row?.getAttribute("data-value");
      const label = (id ? link.current?.rows.get(id)?.secondary?.label : undefined) ?? "";
      const hint = root.querySelector<HTMLElement>("[data-palette-secondary]");
      if (hint !== null) {
        hint.hidden = label === "";
        const text = hint.querySelector("[data-palette-secondary-label]");
        if (text !== null && text.textContent !== label) text.textContent = label;
      }
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(root, { subtree: true, attributes: true, attributeFilter: ["data-selected"] });
    return () => observer.disconnect();
  }, []);

  // The panel paints with the sources that answer from memory; the heavier ones (a server read,
  // an App Center list, the Settings model, Agent avatars) answer once that first frame is up, so
  // the field and its first rows land in the frame the key was pressed in.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => startTransition(() => setSettled(true)), 0);
    });
    return () => {
      cancelAnimationFrame(frame);
      if (timer !== undefined) clearTimeout(timer);
    };
  }, []);
  // Every source of the tab runs from the first frame, so the set (and the results' key) never
  // changes as the panel settles; a deferred one stays idle (`ready` false) until then.
  const query: PaletteQuery = useMemo(
    () => ({ text: text.trim(), tab, place, ready: settled }),
    [text, tab, place, settled],
  );
  const active = useMemo(
    () => sources.filter((s) => tab === "all" || s.tab === tab).sort((a, b) => a.order - b.order),
    [sources, tab],
  );

  // Asked to open while open (the sidebar's Search row again): the caret goes back in the field.
  const firstFocus = useRef(focusRequest);
  useEffect(() => {
    if (focusRequest !== firstFocus.current) inputRef.current?.focus();
  }, [focusRequest]);

  /** The one live region: it outlives the results below, which a tab switch replaces. */
  const live = useRef<HTMLDivElement | null>(null);

  const cycle = (step: 1 | -1) => {
    const tabs = link.current?.tabs ?? allTabs;
    if (tabs.length < 2) return;
    const at = tabs.indexOf(tab);
    moved.current = false;
    setTab(tabs[(at + step + tabs.length) % tabs.length]!);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "End"].includes(event.key))
      moved.current = true;
    const mod = commandKeyHeld(event);
    if (event.key === "Tab" && !mod && !event.altKey) {
      event.preventDefault();
      cycle(event.shiftKey ? -1 : 1);
    } else if (
      (event.key === "ArrowLeft" || event.key === "ArrowRight") &&
      text === "" &&
      !mod &&
      !event.altKey &&
      !event.shiftKey
    ) {
      event.preventDefault();
      cycle(event.key === "ArrowLeft" ? -1 : 1);
    } else if (event.key === "Enter" && modHeld(event)) {
      // The row's second action; cmdk's own Enter would run the first.
      event.preventDefault();
      const id = highlightedRow(event.currentTarget.closest("[cmdk-root]"))?.getAttribute(
        "data-value",
      );
      const item = id ? link.current?.rows.get(id) : undefined;
      if (item !== undefined) link.current?.run(item, item.secondary !== undefined);
    } else if (
      event.key === "Backspace" &&
      text === "" &&
      tab !== "all" &&
      (link.current?.tabs ?? allTabs).includes("all")
    ) {
      event.preventDefault();
      moved.current = false;
      setTab("all");
    } else if (event.key === "ArrowDown" && event.altKey && placePicker !== undefined) {
      event.preventDefault();
      setPlaceOpen(true);
    }
  };

  const onValueChange = (value: string) => {
    moved.current = false;
    const scoped = PREFIXES[value.charAt(0)];
    if (scoped !== undefined && text === "" && (link.current?.tabs ?? allTabs).includes(scoped)) {
      setTab(scoped);
      setText(value.slice(1));
      return;
    }
    setText(value);
  };

  // A click on a tab or in the picker leaves the caret where the keys are read.
  const refocus = () => requestAnimationFrame(() => inputRef.current?.focus());

  return (
    <>
      <CommandInput
        ref={inputRef}
        value={text}
        onValueChange={onValueChange}
        onKeyDown={onKeyDown}
        placeholder={S.commandPalette.placeholder[tab]}
        aria-label={S.commandPalette.title}
        // The filter tabs move with these while the caret stays here.
        aria-keyshortcuts="Tab Shift+Tab"
        className="text-sm"
      />
      {/* Keyed by the sources on screen: each runs as a hook in the results' own render, so the
          set is fixed for as long as one instance lives, and a new tab starts a new one. */}
      <div ref={live} role="status" aria-live="polite" aria-atomic="true" className="sr-only" />
      <PaletteResults
        key={`${tab}\n${active.map(sourceKey).join(",")}`}
        firstFrame={!settled}
        onCommit={onResultsCommit}
        live={live}
        active={active}
        sources={sources}
        allTabs={allTabs}
        tab={tab}
        query={query}
        userId={userId}
        seen={seen.current}
        link={link}
        moved={moved}
        inputRef={inputRef}
        onTab={(next) => {
          moved.current = false;
          setTab(next);
          refocus();
        }}
        onQuery={setText}
        placePicker={placePicker?.render({
          open: placeOpen,
          onOpenChange: (open) => {
            setPlaceOpen(open);
            if (!open) refocus();
          },
        })}
      />
    </>
  );
}

/**
 * The meta row, the list and the foot, with every source on screen run in this one render: an
 * answer is a render of this component and nothing above it, so a keystroke or an arriving answer
 * draws the panel once.
 */
function PaletteResults({
  active,
  sources,
  allTabs,
  tab,
  query,
  userId,
  seen,
  link,
  moved,
  inputRef,
  onTab,
  onQuery,
  placePicker,
  live,
  firstFrame,
  onCommit,
}: {
  live: React.RefObject<HTMLDivElement | null>;
  firstFrame: boolean;
  onCommit?: (() => void) | undefined;
  active: readonly PaletteSource[];
  sources: readonly PaletteSource[];
  allTabs: readonly PaletteTab[];
  tab: PaletteTab;
  query: PaletteQuery;
  userId: string | null;
  seen: { answered: Set<string>; withData: Set<string> };
  link: React.RefObject<PanelLink | null>;
  moved: React.RefObject<boolean>;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onTab: (tab: PaletteTab) => void;
  onQuery: (text: string) => void;
  placePicker: ReactNode;
}) {
  const answers: Record<string, PaletteSourceResult> = {};
  for (const source of active) {
    // A hook, called once per source in a fixed order: the key above remounts this component
    // whenever the set of sources changes (a tab switch). A deferred source shows no rows before
    // the panel is ready, whatever it answers; it may still say it has things to find.
    const answer = source.use;
    const answered = answer(query);
    const result =
      source.defer === true && !query.ready
        ? { items: NO_ITEMS, ...(answered.available === true ? { available: true } : {}) }
        : answered;
    answers[source.id] = result;
    seen.answered.add(source.id);
    if (result.items.length > 0 || result.available === true) seen.withData.add(source.id);
  }
  const [recentQueries, setRecentQueries] = useState(() => readRecentQueries(userId));
  // Only the rows that can be on screen are drawn: a screenful to start with, and another each
  // time the highlight or the scroll nears the last one drawn. New text starts over.
  const [budget, setBudget] = useState({ text: query.text, rows: ROW_STEP });
  const rowsBudget = firstFrame
    ? FIRST_FRAME_ROWS
    : budget.text === query.text
      ? budget.rows
      : ROW_STEP;

  // A tab is offered while one of its sources has data, or has not answered yet; the tab on
  // screen always stays. A source that answered with nothing (no workspace folder yet) is not.
  const tabs = allTabs.filter(
    (t) =>
      t === "all" ||
      t === tab ||
      sources.some((s) => s.tab === t && (seen.withData.has(s.id) || !seen.answered.has(s.id))),
  );
  const recent = query.text === "";
  const perGroup = tab === "all" ? (recent ? ALL_RECENT_ROWS : ALL_RESULT_ROWS) : TAB_ROWS;
  const matched = active
    .map((source) => ({ source, items: answers[source.id]!.items.slice(0, perGroup) }))
    .filter((g) => g.items.length > 0);
  let left = rowsBudget;
  const groups = matched
    .map((g) => {
      const items = g.items.slice(0, Math.max(0, left));
      left -= items.length;
      return { ...g, items };
    })
    .filter((g) => g.items.length > 0);
  const count = matched.reduce((n, g) => n + g.items.length, 0);
  const pending = active.some((s) => answers[s.id]!.pending === true);
  const showRecentQueries = recent && tab === "all" && recentQueries.length > 0;
  const recentQueryItems: PaletteItem[] = showRecentQueries
    ? recentQueries.map((q) => ({
        id: `recent-query:${q}`,
        title: q,
        icon: <LineIcon icon={HistoryIcon} />,
        run: () => onQuery(q),
      }))
    : [];
  const flat = [...recentQueryItems, ...groups.flatMap((g) => g.items)];
  // Headings tell the groups apart; a tab that shows one group says what it is in its own name.
  const headed = groups.length + (showRecentQueries ? 1 : 0) > 1;

  const run = (item: PaletteItem, second: boolean) => {
    if (item.id.startsWith("recent-query:")) {
      item.run();
      return;
    }
    if (!recent) rememberQuery(userId, query.text);
    // Close first: an action may open an overlay of its own, or open the palette again.
    closePalette();
    if (second && item.secondary !== undefined) item.secondary.run();
    else item.run();
  };
  const more = () => {
    if (rowsBudget < count) setBudget({ text: query.text, rows: rowsBudget + ROW_STEP });
  };
  /** The last rows drawn, while more are left undrawn. */
  const tail = new Set(rowsBudget < count ? flat.slice(-3).map((item) => item.id) : []);
  link.current = { tabs, rows: new Map(flat.map((item) => [item.id, item])), run, more };

  // Until the reader moves the highlight it stays on the first row, however the rows arrive (a
  // later source's rows may land above the one cmdk lit first); and a highlight near the last
  // row drawn draws more. Both read the DOM, so neither renders anything when nothing changes.
  // Each commit of these results, for a listener that counts them (a test).
  useLayoutEffect(() => {
    onCommit?.();
  });

  const firstId = flat[0]?.id ?? "";
  const lastFirst = useRef("");
  useLayoutEffect(() => {
    if (firstId === lastFirst.current) return;
    lastFirst.current = firstId;
    const root = inputRef.current?.closest("[cmdk-root]") ?? null;
    const id = highlightedRow(root)?.getAttribute("data-value") ?? "";
    if (!moved.current && firstId !== "" && id !== firstId)
      inputRef.current?.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
  });

  // What a screen reader hears: the tab's name and its count as a tab opens, the count alone
  // once typing pauses. Written straight into the panel's one live region.
  useEffect(() => {
    const region = live.current;
    if (region === null || pending) return;
    const say = S.commandPalette.count(count);
    // The region remembers the tab it last named, across the results it outlives.
    if (region.dataset.tab !== tab) {
      region.dataset.tab = tab;
      region.textContent = `${S.commandPalette.tabs[tab]}, ${say}`;
      return;
    }
    const timer = setTimeout(() => {
      region.textContent = say;
    }, ANNOUNCE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [live, tab, count, pending]);

  return (
    <>
      <div
        data-palette-meta=""
        className="flex min-h-10 items-center gap-3 px-4 py-1.5 text-xs text-muted-foreground"
      >
        <span className="shrink-0 font-medium text-foreground">
          {recent ? S.commandPalette.recent : S.commandPalette.results}
        </span>
        <div className="ml-auto flex min-w-0 items-center gap-3">
          {placePicker}
          <span className="hidden items-center gap-1 sm:flex" aria-hidden>
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd>
            <span>{S.commandPalette.keySelect}</span>
          </span>
          <span className="hidden items-center gap-1 sm:flex" aria-hidden>
            <Kbd>Enter</Kbd>
            <span>{S.commandPalette.keyOpen}</span>
          </span>
          <span className="shrink-0 tabular-nums">
            {pending && count === 0 ? S.commandPalette.searching : S.commandPalette.count(count)}
          </span>
        </div>
      </div>
      <CommandList
        label={S.commandPalette.title}
        onPointerMove={() => {
          moved.current = true;
        }}
        onScroll={(event) => {
          const list = event.currentTarget;
          if (list.scrollTop + list.clientHeight > list.scrollHeight - list.clientHeight / 2)
            more();
        }}
        className="h-[min(26rem,calc(100dvh-16rem))] max-h-none! scroll-py-2 px-2 py-2 data-empty:[&>[cmdk-list-sizer]]:h-full"
      >
        <CommandEmpty className="flex h-full items-center justify-center py-0!">
          <PaletteEmpty pending={pending} recent={recent} />
        </CommandEmpty>
        {showRecentQueries && (
          <CommandGroup heading={S.commandPalette.headings.recentQueries}>
            {recentQueryItems.map((item) => (
              <PaletteRow key={item.id} item={item} text="" onRun={(i) => run(i, false)} />
            ))}
            <CommandItem
              value="recent-query:clear"
              onSelect={() => {
                clearRecentQueries(userId);
                setRecentQueries([]);
              }}
              className="text-muted-foreground [&_.pk-command-item-indicator]:hidden"
            >
              <LineIcon icon={XIcon} />
              <span>{S.commandPalette.clearRecentQueries}</span>
            </CommandItem>
          </CommandGroup>
        )}
        {groups.map(({ source, items }) => (
          <CommandGroup key={source.id} heading={headed ? source.heading() : undefined}>
            {items.map((item) => (
              <PaletteRow
                key={item.id}
                item={item}
                text={query.text}
                onRun={(row) => run(row, false)}
                // The highlight reaching the last rows drawn draws the next screenful.
                {...(tail.has(item.id) ? { onHighlight: more } : {})}
              />
            ))}
          </CommandGroup>
        ))}
      </CommandList>
      <div
        data-palette-foot=""
        className="flex items-center gap-2 border-t border-border px-2 py-2"
      >
        {/* The edge fade only where the strip can scroll (a phone): it is a scroll-driven
            animation, and the dialog waits out its running animations as it opens. */}
        <div className="no-scrollbar max-sm:scroll-fade-x min-w-0 overflow-x-auto">
          {/* Plain toggles, not a Base UI group: the caret stays in the field, so the strip needs
              no roving focus of its own, and the panel opens many times a day. */}
          <div role="group" aria-label={S.commandPalette.tabsLabel} className="flex gap-1">
            {tabs.map((t) => (
              <Button
                key={t}
                variant="ghost"
                size="sm"
                tabIndex={-1}
                aria-pressed={t === tab}
                data-palette-tab=""
                className="font-normal text-muted-foreground aria-pressed:bg-accent aria-pressed:text-foreground"
                onClick={() => onTab(t)}
              >
                {S.commandPalette.tabs[t]}
              </Button>
            ))}
          </div>
        </div>
        <div className="ml-auto hidden shrink-0 items-center gap-3 text-xs text-muted-foreground sm:flex">
          <SecondaryHint />
          {tabs.length > 1 && (
            <span className="flex items-center gap-1" aria-hidden>
              <Kbd>Tab</Kbd>
              <span>{S.commandPalette.keyTabs}</span>
            </span>
          )}
        </div>
      </div>
    </>
  );
}

/** "⌘Enter <second action>": shown and named by the panel's highlight reader, as the light moves. */
function SecondaryHint() {
  return (
    <span className="flex items-center gap-1" aria-hidden data-palette-secondary="" hidden>
      <Kbd>{currentPlatform() === "mac" ? "⌘" : "Ctrl"}</Kbd>
      <Kbd>Enter</Kbd>
      <span data-palette-secondary-label="" />
    </span>
  );
}

/** One result: its mark, its title with the match lit, where it is, and its chord. */
function PaletteRow({
  item,
  text,
  onRun,
  onHighlight,
}: {
  item: PaletteItem;
  text: string;
  onRun: (item: PaletteItem) => void;
  onHighlight?: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const row = ref.current;
    if (row === null || onHighlight === undefined) return;
    const check = () => {
      if (row.getAttribute("data-selected") === "true") onHighlight();
    };
    const observer = new MutationObserver(check);
    observer.observe(row, { attributes: true, attributeFilter: ["data-selected"] });
    return () => observer.disconnect();
  }, [onHighlight]);
  const id = useId();
  const detailId = item.detail !== undefined ? `${id}-detail` : undefined;
  return (
    <CommandItem
      ref={ref}
      value={item.id}
      onSelect={() => onRun(item)}
      aria-describedby={detailId}
      // Off-screen rows skip layout and paint until they scroll in.
      className="min-h-9 gap-3 px-2.5 [contain-intrinsic-size:auto_2.25rem] [content-visibility:auto] [&_.pk-command-item-indicator]:hidden"
    >
      <span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground">
        {item.icon}
      </span>
      <span className="min-w-0 shrink truncate">
        <Highlighted text={item.title} query={text} />
      </span>
      {item.detail !== undefined && (
        <span id={detailId} className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {item.detail}
        </span>
      )}
      {item.shortcut ? (
        <CommandShortcut className="ms-auto tracking-normal">{item.shortcut}</CommandShortcut>
      ) : null}
    </CommandItem>
  );
}

/** The title with the query's matched spans set apart: weight and a glacier wash. */
function Highlighted({ text, query }: { text: string; query: string }) {
  const ranges = matchRanges(text, query);
  if (ranges.length === 0) return <>{text}</>;
  const parts: ReactNode[] = [];
  let at = 0;
  for (const [start, end] of ranges) {
    if (start > at) parts.push(<Fragment key={`t${at}`}>{text.slice(at, start)}</Fragment>);
    parts.push(
      <mark key={`m${start}`} className="rounded-xs bg-ring/15 font-medium text-foreground">
        {text.slice(start, end)}
      </mark>,
    );
    at = end;
  }
  if (at < text.length) parts.push(<Fragment key={`t${at}`}>{text.slice(at)}</Fragment>);
  return <>{parts}</>;
}

/** No rows: still searching, nothing recent, or nothing found. */
function PaletteEmpty({ pending, recent }: { pending: boolean; recent: boolean }) {
  // Hold the frame while an answer is on its way (the count says so), so "nothing found" never
  // flashes before the rows it would have found.
  if (pending) return null;
  return (
    <Empty className="gap-3 py-0">
      <EmptyHeader className="gap-3">
        <EmptyMedia
          variant="icon"
          className="size-12 rounded-xl bg-card text-foreground shadow-2 ring-1 ring-foreground/10"
        >
          <LineIcon icon={SearchIcon} box={20} />
        </EmptyMedia>
        <EmptyTitle className="text-sm">
          {recent ? S.commandPalette.noRecents : S.commandPalette.noResults}
        </EmptyTitle>
        <EmptyDescription className="max-w-md text-xs break-keep">
          {recent ? S.commandPalette.noRecentsHint : S.commandPalette.noResultsHint}
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
