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
 * Each source is a hook, run in its own slot component so the set of sources can change with the
 * tab; a slot reports its answer up in a layout effect, so a source that answers at once paints
 * with the field. The list area has a fixed height: rows that arrive later fill it without moving
 * the panel, and an async source keeps its last rows until the next answer replaces them.
 */
import { Fragment, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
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
  Kbd,
  ToggleGroup,
  ToggleGroupItem,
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

/** The scope prefixes, typed as the field's first character. */
const PREFIXES: Readonly<Record<string, PaletteTab>> = {
  ">": "commands",
  "@": "agents",
  "#": "conversations",
};

export interface PalettePlacePicker {
  /** The picker's trigger and menu, drawn by the host that knows the Projects and machines. */
  render: (props: { open: boolean; onOpenChange: (open: boolean) => void }) => ReactNode;
}

export interface PaletteDialogProps {
  sources: readonly PaletteSource[];
  place: PalettePlace;
  placePicker?: PalettePlacePicker | undefined;
  /** Whose recent searches to show and keep. */
  userId: string | null;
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
      // The kit's command dialog gives the panel its motion: a fade on effects.fast both ways,
      // with no scale or travel, and only a fade under reduced motion.
      className="top-[max(1rem,12dvh)] max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-none gap-0 [--scroll-hint-gap:0px] [--scroll-hint-pad:0px] sm:max-w-[53rem]"
    >
      {/* Keyed by the opening: each one starts over on the tab and text it asked for. */}
      <Command
        key={state.opening}
        shouldFilter={false}
        loop
        label={S.commandPalette.title}
        // The kit's root fills its box; here it is the panel's whole height, laid out by its parts.
        className="h-auto! min-h-0 bg-transparent [&_[data-slot=command-input-wrapper]]:p-2 [&_[data-slot=command-input-wrapper]]:pb-2"
      >
        <PalettePanel {...props} initialTab={state.tab} initialQuery={state.query} />
      </Command>
    </CommandDialog>
  );
}

function PalettePanel({
  sources,
  place,
  placePicker,
  userId,
  initialTab,
  initialQuery,
}: PaletteDialogProps & { initialTab: PaletteTab; initialQuery: string }) {
  /** The tabs that have a source; All only when more than one does. */
  const allTabs = useMemo(() => {
    const present = new Set(sources.map((s) => s.tab));
    return PALETTE_TABS.filter((t) => (t === "all" ? present.size > 1 : present.has(t)));
  }, [sources]);
  const [tab, setTabState] = useState<PaletteTab>(() =>
    allTabs.includes(initialTab) ? initialTab : (allTabs[0] ?? "all"),
  );
  /** The sources that showed they have something to find, in this opening. */
  const [withData, setWithData] = useState<ReadonlySet<string>>(() => new Set());
  const [text, setText] = useState(initialQuery);
  const [selected, setSelected] = useState("");
  const [placeOpen, setPlaceOpen] = useState(false);
  const [recentQueries, setRecentQueries] = useState(() => readRecentQueries(userId));
  const inputRef = useRef<HTMLInputElement | null>(null);

  const setTab = useCallback((next: PaletteTab) => setTabState(next), []);

  // cmdk owns the highlight (the arrow keys, the pointer, the first row after each search) and
  // points the field's aria-activedescendant at it. A controlled value would leave that pointer a
  // step behind, so the panel only reads which row is highlighted: for ⌘Enter and the foot's hint.
  useLayoutEffect(() => {
    const root = inputRef.current?.closest<HTMLElement>("[cmdk-root]") ?? null;
    if (root === null) return;
    const read = () => {
      const row = root.querySelector("[cmdk-item][data-selected=true]");
      setSelected(row?.getAttribute("data-value") ?? "");
      // cmdk 1.1 leaves the field's pointer empty when the highlight moves without the field's
      // own keys (the first row after a search); the field names the highlighted row here.
      const field = root.querySelector("[cmdk-input]");
      if (row?.id) field?.setAttribute("aria-activedescendant", row.id);
      else field?.removeAttribute("aria-activedescendant");
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(root, { subtree: true, attributes: true, attributeFilter: ["data-selected"] });
    return () => observer.disconnect();
  }, []);

  const query: PaletteQuery = useMemo(
    () => ({ text: text.trim(), tab, place }),
    [text, tab, place],
  );
  const active = useMemo(
    () => sources.filter((s) => tab === "all" || s.tab === tab).sort((a, b) => a.order - b.order),
    [sources, tab],
  );

  const [answers, setAnswers] = useState<Readonly<Record<string, PaletteSourceResult>>>({});
  const report = useCallback((id: string, result: PaletteSourceResult) => {
    setAnswers((prev) => {
      const was = prev[id];
      // The same rows in a new array (a source that re-filters on every render) are no news:
      // reporting them would render the panel again, which would run the source again.
      if (was !== undefined && was.pending === result.pending && sameItems(was.items, result.items))
        return prev;
      return { ...prev, [id]: result };
    });
    if (result.items.length > 0 || result.available === true)
      setWithData((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
  }, []);

  // A tab is offered while one of its sources has data, or has not answered yet; the tab on
  // screen always stays. A source that answered with nothing (no workspace folder yet) is not.
  const tabs = allTabs.filter(
    (t) =>
      t === "all" ||
      t === tab ||
      sources.some((s) => s.tab === t && (withData.has(s.id) || answers[s.id] === undefined)),
  );
  const recent = query.text === "";
  const perGroup = tab === "all" ? (recent ? ALL_RECENT_ROWS : ALL_RESULT_ROWS) : TAB_ROWS;
  const matched = active
    .map((source) => ({
      source,
      items: (answers[source.id]?.items ?? []).slice(0, perGroup),
      pending: answers[source.id]?.pending === true,
    }))
    .filter((g) => g.items.length > 0);
  // Only the rows that can be on screen are drawn: a screenful to start with, and another each
  // time the highlight or the scroll nears the last one drawn.
  const [budget, setBudget] = useState(ROW_STEP);
  useLayoutEffect(() => setBudget(ROW_STEP), [text, tab]);
  let left = budget;
  const groups = matched
    .map((g) => {
      const items = g.items.slice(0, Math.max(0, left));
      left -= items.length;
      return { ...g, items };
    })
    .filter((g) => g.items.length > 0);
  const total = matched.reduce((n, g) => n + g.items.length, 0);
  const more = () => setBudget((b) => (b < total ? b + ROW_STEP : b));
  const pending = active.some((s) => answers[s.id]?.pending === true);
  const showRecentQueries = recent && tab === "all" && recentQueries.length > 0;
  const recentQueryItems: PaletteItem[] = showRecentQueries
    ? recentQueries.map((q) => ({
        id: `recent-query:${q}`,
        title: q,
        icon: <LineIcon icon={HistoryIcon} />,
        run: () => setText(q),
      }))
    : [];
  const flat = [...recentQueryItems, ...groups.flatMap((g) => g.items)];
  const count = total;
  // Until the reader moves the highlight, it stays on the first row, however the rows arrive:
  // a later source's rows may land above the one cmdk lit first.
  const moved = useRef(false);
  const firstId = flat[0]?.id ?? "";
  useLayoutEffect(() => {
    moved.current = false;
  }, [text, tab]);
  useLayoutEffect(() => {
    if (moved.current || firstId === "" || selected === firstId) return;
    inputRef.current?.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
  }, [firstId, selected]);
  const current = flat.some((item) => item.id === selected) ? selected : (flat[0]?.id ?? "");
  const currentItem = flat.find((item) => item.id === current) ?? null;
  const currentAt = flat.findIndex((item) => item.id === current);
  useLayoutEffect(() => {
    if (currentAt >= 0 && currentAt >= flat.length - 3) more();
  });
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

  const cycle = (step: 1 | -1) => {
    if (tabs.length < 2) return;
    const at = tabs.indexOf(tab);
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
      if (currentItem !== null) run(currentItem, currentItem.secondary !== undefined);
    } else if (event.key === "Backspace" && text === "" && tab !== "all" && tabs.includes("all")) {
      event.preventDefault();
      setTab("all");
    } else if (event.key === "ArrowDown" && event.altKey && placePicker !== undefined) {
      event.preventDefault();
      setPlaceOpen(true);
    }
  };

  const onValueChange = (value: string) => {
    const scoped = PREFIXES[value.charAt(0)];
    if (scoped !== undefined && text === "" && tabs.includes(scoped)) {
      setTab(scoped);
      setText(value.slice(1));
      return;
    }
    setText(value);
  };

  // A click on a tab or in the picker leaves the caret where the keys are read.
  const refocus = () => requestAnimationFrame(() => inputRef.current?.focus());

  const mac = currentPlatform() === "mac";
  const title = recent ? S.commandPalette.recent : S.commandPalette.results;

  return (
    <>
      {active.map((source) => (
        <SourceSlot key={source.id} source={source} query={query} report={report} />
      ))}
      <CommandInput
        ref={inputRef}
        value={text}
        onValueChange={onValueChange}
        onKeyDown={onKeyDown}
        placeholder={S.commandPalette.placeholder[tab]}
        aria-label={S.commandPalette.title}
        className="text-sm"
      />
      <div className="border-t border-border" />
      <div className="flex min-h-10 items-center gap-3 px-4 py-1.5 text-xs text-muted-foreground">
        <span className="shrink-0 font-medium text-foreground">{title}</span>
        <div className="ml-auto flex min-w-0 items-center gap-3">
          {placePicker?.render({
            open: placeOpen,
            onOpenChange: (open) => {
              setPlaceOpen(open);
              if (!open) refocus();
            },
          })}
          <span className="hidden items-center gap-1 sm:flex" aria-hidden>
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd>
            <span>{S.commandPalette.keySelect}</span>
          </span>
          <span className="hidden items-center gap-1 sm:flex" aria-hidden>
            <Kbd>Enter</Kbd>
            <span>{S.commandPalette.keyOpen}</span>
          </span>
          <span className="shrink-0 tabular-nums" role="status" aria-live="polite">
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
        className="h-[min(26rem,calc(100dvh-16rem))] max-h-none! scroll-py-2 px-2 pb-2 data-empty:[&>[cmdk-list-sizer]]:h-full"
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
                onRun={(i) => run(i, false)}
              />
            ))}
          </CommandGroup>
        ))}
      </CommandList>
      <div className="flex items-center gap-2 border-t border-border px-2 py-2">
        <div className="no-scrollbar min-w-0 overflow-x-auto">
          <ToggleGroup
            size="sm"
            value={[tab]}
            onValueChange={(values: unknown[]) => {
              const next = values[0];
              if (typeof next === "string" && (tabs as readonly string[]).includes(next)) {
                setTab(next as PaletteTab);
              }
              refocus();
            }}
            aria-label={S.commandPalette.tabsLabel}
          >
            {tabs.map((t) => (
              <ToggleGroupItem key={t} value={t} tabIndex={-1} className="font-normal">
                {S.commandPalette.tabs[t]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <div className="ml-auto hidden shrink-0 items-center gap-3 text-xs text-muted-foreground sm:flex">
          {currentItem?.secondary !== undefined && (
            <span className="flex items-center gap-1" aria-hidden>
              <Kbd>{mac ? "⌘" : "Ctrl"}</Kbd>
              <Kbd>Enter</Kbd>
              <span>{currentItem.secondary.label}</span>
            </span>
          )}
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

function sameItems(a: readonly PaletteItem[], b: readonly PaletteItem[]): boolean {
  return a === b || (a.length === b.length && a.every((item, i) => item === b[i]));
}

/** Runs one source's hook and hands its answer to the panel before paint. */
function SourceSlot({
  source,
  query,
  report,
}: {
  source: PaletteSource;
  query: PaletteQuery;
  report: (id: string, result: PaletteSourceResult) => void;
}) {
  const result = source.use(query);
  useLayoutEffect(() => {
    report(source.id, result);
  }, [report, source.id, result.items, result.pending]);
  return null;
}

/** One result: its mark, its title with the match lit, where it is, and its chord. */
function PaletteRow({
  item,
  text,
  onRun,
}: {
  item: PaletteItem;
  text: string;
  onRun: (item: PaletteItem) => void;
}) {
  const detailId = item.detail !== undefined ? `palette-detail-${item.id}` : undefined;
  return (
    <CommandItem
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
