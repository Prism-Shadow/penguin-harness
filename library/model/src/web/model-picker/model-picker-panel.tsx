/**
 * The model picker's inside, the same in every popup that holds it (model-picker-modal.tsx): a
 * search box over two columns, the providers on the left and their models on the right.
 *
 * - **The left side** says where to look: everything, each provider with how many models it has,
 *   and last the models without a key. With one provider there is nothing to choose, so it is not
 *   there. In a sheet it is a row that scrolls sideways, over the list.
 * - **The list** (PickerList) draws only the lines in sight. A line carries its maker's mark, its
 *   name, small words for what the Project or the price adds, and at fixed places the picture
 *   icon, the key icon and the tick; it names its provider only where providers are mixed.
 * - **Search** goes through every provider, whichever one is chosen: the left side stands on
 *   "All" with the matches counted per provider, and one press narrows them to one.
 * - **Keyboard**: the search box keeps the focus and ↑/↓ walk the lines, Enter chooses; ← at its
 *   start goes to the providers, → or Enter comes back. ⌥1–9 (Alt off macOS) go to a provider;
 *   while ⌥ is held each shows its digit. Escape empties the search, then closes.
 * - **The foot** holds what the host adds (the thinking level) and, under the providers, the way to
 *   the Models page; without the left side that way stands beside the search box.
 */
import {
  Fragment,
  memo,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";
import { useNavigate } from "react-router";
import { KeyRoundIcon, LayoutGridIcon, Settings2Icon } from "lucide-react";
import type { ModelInfo } from "@prismshadow/penguin-server/api";
import {
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Kbd,
  SearchInput,
  cn,
  useScrollFade,
} from "@prismshadow/penguin-kit";
import { S, rememberProject } from "@prismshadow/penguin-web/internal";
import { ProviderMark } from "../brand-mark";
import { setKeyPath } from "../connect-link";
import {
  ALL_VIEW,
  KEYLESS_VIEW,
  countOf,
  groupShortcutIndex,
  isTyping,
  moveHighlight,
  pickerAction,
} from "./model-picker-logic";
import { MARK_TILE, PickerList, type PickerListHandle } from "./model-picker-list";
import { ROW, type ModelPicker, type ModelPickerOptions } from "./use-model-picker";

/**
 * The left side's ground and the quiet text on it: the sidebar's, one step darker than the list. In
 * dark a popup lies two planes above the sidebar, so there it is halfway between them.
 */
const GROUND =
  "bg-[light-dark(var(--sidebar),color-mix(in_oklab,var(--sidebar),var(--popover)))] [--muted-foreground:var(--sidebar-muted-foreground)]";

export interface ModelPickerPanelProps extends Omit<
  ModelPickerOptions,
  "projectId" | "purpose" | "models"
> {
  picker: ModelPicker;
  /** In a sheet at the bottom of a narrow window, or in a popup of its own. */
  layout: "popup" | "sheet";
  onChoose: (model: ModelInfo) => void;
  /** Closes the popup without a pick. */
  onClose: () => void;
  /** What the host adds to the foot. */
  foot?: ReactNode;
}

export function ModelPickerPanel({
  picker,
  layout,
  value,
  defaultModel,
  onChoose,
  onClear,
  clearLabel,
  onOpenModels,
  stay = false,
  held,
  foot,
  onClose,
}: ModelPickerPanelProps) {
  const navigate = useNavigate();
  const search = useRef<HTMLInputElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const list = useRef<PickerListHandle>(null);
  const listId = useId();
  const [altHeld, setAltHeld] = useState(false);
  const { catalog, solo, items, active, view, query } = picker;
  const sheet = layout === "sheet";

  const openModels = (provider?: string) => {
    onClose();
    if (onOpenModels) {
      onOpenModels();
      return;
    }
    if (picker.projectId) rememberProject(picker.projectId);
    void navigate(provider === undefined ? "/models" : setKeyPath(provider));
  };

  if (!catalog.keyed) {
    return (
      <Empty data-testid="model-picker-no-key-overlay" className="border-0">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <KeyRoundIcon />
          </EmptyMedia>
          <EmptyTitle>{S.modelPicker.noKeyTitle}</EmptyTitle>
          <EmptyDescription>{S.modelPicker.noKeyHint}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button size="sm" onClick={() => openModels()}>
            {S.modelPicker.goToModels}
          </Button>
        </EmptyContent>
      </Empty>
    );
  }

  const choose = (index: number) => {
    const item = items[index];
    if (
      item === undefined ||
      (held !== undefined && item.kind !== "keyless" && item.kind !== "back")
    ) {
      return;
    }
    if (item.kind === "model") onChoose(item.model);
    else if (item.kind === "clear") onClear?.();
    else if (item.kind === "keyless") picker.setView(KEYLESS_VIEW);
    else if (item.kind === "back") picker.setView(ALL_VIEW);
  };

  const views = [
    ALL_VIEW,
    ...catalog.groups.map((g) => g.id),
    ...(catalog.keyless.length > 0 ? [KEYLESS_VIEW] : []),
  ];
  const go = (index: number, focus?: boolean) => {
    const next = views[index];
    if (next === undefined) return;
    picker.setView(next);
    if (focus) rail.current?.querySelectorAll<HTMLElement>("[role=tab]")[index]?.focus();
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLElement>) => {
    setAltHeld(e.key === "Alt" || e.altKey);
    const jump = groupShortcutIndex(e);
    if (jump === null) return;
    // Claimed even past the last provider, so Option+digit never types its symbol (¡, ™, …) into
    // the search box while the picker is up.
    e.preventDefault();
    if (!solo && jump < catalog.groups.length) go(jump + 1);
  };

  const onSearchKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      choose(active);
      return;
    }
    const box = e.currentTarget;
    const plain = !e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey;
    if (e.key === "ArrowLeft" && plain && !solo && box.selectionEnd === 0) {
      e.preventDefault();
      go(views.indexOf(view), true);
      return;
    }
    const action = pickerAction(e);
    if (action === null) return;
    e.preventDefault();
    const next = moveHighlight(items, active, action, list.current?.page() ?? 1);
    if (next < 0) return;
    list.current?.show(next);
    picker.setActive(next);
  };

  const onRailKey = (e: ReactKeyboardEvent<HTMLElement>) => {
    const at = views.indexOf(view);
    const [back, forth, across] = sheet
      ? ["ArrowLeft", "ArrowRight", "ArrowDown"]
      : ["ArrowUp", "ArrowDown", "ArrowRight"];
    const to =
      e.key === back
        ? (at - 1 + views.length) % views.length
        : e.key === forth
          ? (at + 1) % views.length
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? views.length - 1
              : null;
    if (to !== null && !e.altKey) {
      e.preventDefault();
      go(to, true);
    } else if (e.key === across || e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      search.current?.focus();
    } else if (isTyping(e)) {
      // The character lands in the box the focus has just moved to.
      search.current?.focus();
    }
  };

  const manage = !stay;
  // Nothing at the foot beside the way to the Models page: the list goes down to the end.
  const listToEnd = manage && !foot && !solo && !sheet;
  const total = countOf(catalog.groups);
  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      onKeyDown={onKeyDown}
      onKeyUp={(e) => setAltHeld(e.altKey)}
      onBlur={() => setAltHeld(false)}
      // A press on a provider or a model leaves the focus in the search box, so typing goes on.
      onMouseDown={(e) => {
        if (!(e.target instanceof HTMLInputElement)) e.preventDefault();
      }}
    >
      <div className="@container/search flex shrink-0 items-center border-b pe-1.5">
        <SearchInput
          ref={search}
          // ui-allow raw-control: the list draws only its lines in sight, which the kit's Command cannot.
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-autocomplete="list"
          {...(active >= 0 ? { "aria-activedescendant": `${listId}-${active}` } : {})}
          value={query}
          onValueChange={picker.setQuery}
          placeholder={S.modelPicker.search(total)}
          aria-label={S.modelPicker.search(total)}
          onKeyDown={onSearchKey}
          className={cn(
            "flex-1 rounded-none! border-0! bg-transparent! ps-2 shadow-none! ring-0! ring-offset-0!",
            // On a phone the empty box says its words into the clear button's empty place.
            "@max-sm/search:[&_input:placeholder-shown]:-me-8",
            sheet ? "h-12!" : "h-11!",
          )}
        />
        {(sheet || solo) && manage && (
          <Button
            variant="ghost"
            size="sm"
            aria-label={S.modelPicker.manage}
            onClick={() => openModels()}
            className="text-muted-foreground"
          >
            <Settings2Icon />
            {/* The icon alone where the search box would cut its own words for it: on the smallest
                phones, and with large text on the others. */}
            <span className="@max-[19rem]/search:hidden">{S.modelPicker.manageShort}</span>
          </Button>
        )}
      </div>
      {held !== undefined && (
        <p className="shrink-0 border-b px-4.5 py-2 text-sm text-pretty text-muted-foreground">
          {held}
        </p>
      )}
      <div
        className={cn(
          "grid min-h-0",
          solo || sheet
            ? "grid-cols-[minmax(0,1fr)]"
            : "grid-cols-[max(calc(var(--spacing)*46),11.5rem)_minmax(0,1fr)]",
        )}
        // The list's own height, or what is left for it; the foot takes what it needs. Under a list
        // that goes on beside the foot that is a fixed height, or the list's lines would count for it.
        style={{
          gridTemplateRows: `${sheet && !solo ? "auto " : ""}minmax(0, calc(var(--spacing) * ${picker.settled?.[layout] ?? 13})) ${listToEnd ? "calc(var(--spacing) * 11)" : "auto"}`,
        }}
      >
        {!solo && (
          <Rail ref={rail} sheet={sheet} onKeyDown={onRailKey}>
            {views.map((id, index) => (
              <RailEntry
                key={id}
                id={id}
                label={
                  id === ALL_VIEW
                    ? S.modelPicker.all
                    : id === KEYLESS_VIEW
                      ? S.models.noKey
                      : catalog.groups[index - 1]!.provider.label
                }
                count={picker.counts.get(id) ?? 0}
                total={picker.totals.get(id) ?? 0}
                chosen={id === view}
                digit={
                  altHeld && index > 0 && index <= Math.min(9, catalog.groups.length) ? index : null
                }
                sheet={sheet}
                controls={listId}
                onChoose={picker.setView}
              />
            ))}
          </Rail>
        )}
        <PickerList
          ref={list}
          id={listId}
          picker={picker}
          row={ROW[layout]}
          sheet={sheet}
          value={value}
          {...(defaultModel !== undefined ? { defaultModel } : {})}
          clearLabel={clearLabel ?? S.modelPicker.clearAssignment}
          held={held !== undefined}
          onChoose={choose}
          {...(stay || onOpenModels !== undefined ? {} : { onSetKey: openModels })}
          {...(listToEnd ? { className: "row-span-2" } : {})}
        />
        {(solo || sheet) && foot ? (
          <div
            className={cn(
              "flex min-h-11 flex-wrap items-center border-t px-1.5 py-1.5",
              sheet && "pb-[max(--spacing(1.5),env(safe-area-inset-bottom))]",
            )}
          >
            {foot}
          </div>
        ) : null}
        {!solo && !sheet && (manage || foot) ? (
          <Fragment>
            <div className={cn(GROUND, "flex min-h-11 items-center border-e border-t px-1.5")}>
              {manage && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => openModels()}
                  className="w-full justify-start gap-2 px-2.5 text-muted-foreground hover:bg-sidebar-accent/50"
                >
                  <span className="grid size-4.5 shrink-0 place-items-center">
                    <Settings2Icon />
                  </span>
                  {S.modelPicker.manage}
                </Button>
              )}
            </div>
            {foot && (
              <div className="flex min-h-11 flex-wrap items-center border-t px-1.5 py-1.5">
                {foot}
              </div>
            )}
          </Fragment>
        ) : null}
      </div>
    </div>
  );
}

/** The left side: its ground stays whole while its entries fade at an edge they go on past. */
function Rail({
  ref,
  sheet,
  onKeyDown,
  children,
}: {
  ref: Ref<HTMLDivElement>;
  sheet: boolean;
  onKeyDown: (e: ReactKeyboardEvent<HTMLElement>) => void;
  children: ReactNode;
}) {
  const scroller = useScrollFade<HTMLDivElement>(sheet ? "x" : "y");
  return (
    <div ref={ref} className={cn(GROUND, "grid min-h-0 min-w-0", sheet ? "border-b" : "border-e")}>
      <div
        ref={scroller}
        // ui-allow raw-control: the kit's Tabs own their panels; these choose what one list shows.
        role="tablist"
        aria-label={S.modelPicker.providers}
        aria-orientation={sheet ? "horizontal" : "vertical"}
        onKeyDown={onKeyDown}
        className={cn(
          "no-scrollbar flex p-1.5 [--scroll-fade-size:--spacing(6)]",
          sheet
            ? "scroll-px-8 gap-1 overflow-x-auto overscroll-x-contain scroll-fade-x"
            : "min-h-0 scroll-py-8 flex-col gap-px overflow-y-auto overscroll-contain scroll-fade-y",
        )}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * One entry of the left side: a mark, a name that is never cut, and a count. The arrow keys in the
 * list leave it alone.
 */
const RailEntry = memo(function RailEntry({
  id,
  label,
  count,
  total,
  chosen,
  digit,
  sheet,
  controls,
  onChoose,
}: {
  id: string;
  label: string;
  count: number;
  /** The most the count can be: it keeps that width, so a search moves nothing beside it. */
  total: number;
  chosen: boolean;
  /** The ⌥ digit that goes to it, shown in the count's place while ⌥ is held. */
  digit: number | null;
  sheet: boolean;
  controls: string;
  onChoose: (id: string) => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (chosen) button.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [chosen]);
  return (
    <Button
      ref={button}
      variant="ghost"
      // ui-allow raw-control: see the tablist it is in.
      role="tab"
      aria-selected={chosen}
      aria-controls={controls}
      tabIndex={chosen ? 0 : -1}
      onClick={() => onChoose(id)}
      className={cn(
        "h-auto min-h-8 shrink-0 justify-start rounded-md px-2.5 text-start font-normal",
        // Inside its edge: the row it stands in scrolls and would cut a ring around it.
        "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-0 focus-visible:ring-inset",
        sheet ? "gap-1.5" : "w-full gap-2 whitespace-normal",
        // Lit on a darker ground, as the sidebar's current row is.
        chosen
          ? "bg-sidebar-accent font-medium ring-1 ring-edge-soft ring-inset hover:bg-sidebar-accent"
          : "hover:bg-sidebar-accent/50",
        count === 0 && "text-muted-foreground",
      )}
    >
      {id === ALL_VIEW || id === KEYLESS_VIEW ? (
        <span aria-hidden className="grid size-4.5 shrink-0 place-items-center">
          {id === ALL_VIEW ? <LayoutGridIcon /> : <KeyRoundIcon />}
        </span>
      ) : (
        <ProviderMark
          id={id}
          label={label}
          className={cn(MARK_TILE, count === 0 && "opacity-50")}
        />
      )}
      <span className={cn("min-w-0", !sheet && "flex-1 py-1 leading-4.5 wrap-anywhere")}>
        {label}
      </span>
      <span
        style={{ minWidth: `${String(total).length}ch` }}
        className={cn(
          "relative text-xs text-muted-foreground tabular-nums",
          !sheet && "shrink-0 text-end",
        )}
      >
        <span className={digit === null ? undefined : "invisible"}>{count}</span>
        {digit !== null && (
          <Kbd aria-hidden className="absolute end-0 top-1/2 -translate-y-1/2">
            {digit}
          </Kbd>
        )}
      </span>
    </Button>
  );
});
