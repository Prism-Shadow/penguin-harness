/**
 * The model picker: the kit's ModelSelector list (a Command) over the Project's model catalog.
 * Two roots share one body: `ModelPickerModal` is the kit's ModelSelectorDialog, with no trigger
 * (the in-session `/model` switch, a workbench asking for a model), and ModelCatalogSelect
 * (model-select.tsx) is the kit's ModelSelector, a trigger and a popover (the composer's pill,
 * the dialog forms' field).
 *
 * - **Rows** are ModelSelectorItems under one ModelSelectorGroup per provider group, in the
 *   models page's saved group order: the group's mark, the model's name, its marks
 *   (pickerRowTags: default / vision / fast / free / discount, as Badges) and a key icon for a
 *   model without a key. The chosen model carries the item's check.
 * - **Opens on the current model**: it is the highlighted row, scrolled to the middle of the
 *   list. With nothing chosen, the first row of the first group with a key.
 * - **Search** replaces the groups with matches from every group, still grouped by provider,
 *   best matches first (model-picker-logic.ts: the Command does not filter itself). Escape with
 *   text in the box empties it; the next Escape closes.
 * - **Models without a key** follow visibleChatModels: hidden unless selected or the Project
 *   default, with an item at the end that lists them (and then hides them again). When no model
 *   has a key the list gives way to an empty state that leads to the Models page.
 * - **Keyboard**: the search box keeps focus and ↑/↓ walk the rows (the Command's own), Enter
 *   chooses, ⌥1–9 (Alt off macOS) jump to a group, whose heading shows its digit.
 *
 * What the body holds (the query, the toggle, the highlight) is reset once the popup has closed,
 * so every opening starts on the current model.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { useNavigate } from "react-router";
import { EyeIcon, EyeOffIcon, KeyRoundIcon, XIcon } from "lucide-react";

import type { ModelInfo, ModelRefDto } from "@prismshadow/penguin-server/api";
import {
  Badge,
  Button,
  Command,
  CommandItem,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Kbd,
  ModelSelectorDialog,
  ModelSelectorEmpty,
  ModelSelectorGroup,
  ModelSelectorInput,
  ModelSelectorBadges,
  ModelSelectorItem,
  ModelSelectorItemId,
  ModelSelectorList,
  ModelSelectorName,
  ModelSelectorSeparator,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import {
  S,
  hasConfiguredKey,
  sameModelRef,
  loadModelGroupOrder,
  rememberProject,
  useProjectIfAny,
  type ModelTag,
} from "@prismshadow/penguin-web/internal";
import { ProviderMark } from "../brand-mark";
import { useSwapFade } from "@prismshadow/penguin-library-workspace/web/motion";
import {
  entryRow,
  groupShortcutIndex,
  hasKeyedPickerModel,
  hiddenModelCount,
  initialGroupId,
  modelLabel,
  pickerGroups,
  pickerRowTags,
  searchPickerGroups,
  type PickerGroup,
} from "./model-picker-logic";

/** A model's item value: its (provider, model id) pair, which names one row of the catalog. */
export function modelKey(m: ModelRefDto): string {
  return `${m.provider}:${m.modelId}`;
}

/** The two items after the models: they act, they choose no model. */
const TOGGLE_ITEM = "\u0000toggle";
const CLEAR_ITEM = "\u0000clear";

function isMacPlatform(): boolean {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);
}

/**
 * A mark's Badge. Marks name what a model is, can do or costs, never a state that needs the
 * person, so none takes a status colour: what this Project chose (default, in use) is the
 * filled neutral, the rest are outlined.
 */
function tagVariant(tone: ModelTag["tone"]): "secondary" | "outline" {
  return tone === "info" ? "secondary" : "outline";
}

/** What the picker's body takes from its host, whichever root draws it. */
export interface ModelPickerOptions {
  /** Workbenches may open outside the main ProjectProvider. */
  projectId?: string;
  models: ModelInfo[];
  /** `tool`: a tool binding's candidates, whose tool models are listed; `chat` leaves them out. */
  purpose?: "chat" | "tool";
  /** Offers an item that removes the assignment; absent where an empty value is no choice. */
  onClear?: () => void;
  /** That item's words, where removing the assignment means something more specific. */
  clearLabel?: string;
  /** Currently selected (provider, modelId) pair; null = not yet chosen. */
  value: ModelRefDto | null;
  defaultModel?: ModelRefDto;
  /** Opens the Models page from the no-key state; defaults to navigating to `/models`. */
  onOpenModels?: () => void;
  /** Why no other model can be chosen now: said over the list, whose models are then off. */
  held?: string;
}

/**
 * The picker's state and its Command root's props: the query, the key-less toggle and the
 * highlighted row. `reset` puts it back for the next opening (the roots call it once the popup
 * has closed).
 */
export function useModelPicker({
  open,
  projectId: explicitProjectId,
  models,
  purpose = "chat",
  value,
  defaultModel,
}: Pick<ModelPickerOptions, "projectId" | "models" | "purpose" | "value" | "defaultModel"> & {
  /** The popup is open. The list is worked out only while it is, or while it is still closing. */
  open: boolean;
}) {
  // Shown from the opening until the closing has finished (reset), so the list does not empty
  // while the popup fades out; a closed picker beside the composer costs nothing per keystroke.
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  const live = open || shown;
  const project = useProjectIfAny();
  const projectId = explicitProjectId ?? project?.currentProject?.projectId ?? null;
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  /** The highlighted item; null until the keyboard or the pointer moves it (then: the opening rule). */
  const [highlight, setHighlight] = useState<string | null>(null);
  /** Bumped by every closing and by a group jump: the body scrolls the highlight into view on it. */
  const [scrollTick, setScrollTick] = useState(0);
  // The models page's dragged group order, read again after each closing, so an order changed
  // there is picked up on the next open without a reload.
  const [closings, setClosings] = useState(0);
  const groupOrder = useMemo(
    () => (closings >= 0 ? loadModelGroupOrder(projectId) : []),
    [projectId, closings],
  );

  const searching = query.trim() !== "";
  const visibility = {
    showAll,
    selected: value,
    defaultModel: defaultModel ?? null,
    groupOrder,
    // A tool binding's picker lists its tool models; chat's leaves them out (visibleChatModels).
    tools: purpose === "tool",
  };
  const listed = live ? models : [];
  const groups = pickerGroups(listed, visibility);
  const results = searching ? searchPickerGroups(listed, { ...visibility, query }) : [];
  const shownGroups: PickerGroup<ModelInfo>[] = searching ? results : groups;
  const hidden = live ? hiddenModelCount(models, { ...visibility, query }) : 0;

  /** The opening rule: the current model, else the first row of the first group with a key. */
  const openingItem = (): string | undefined => {
    if (searching) {
      const top = results[0]?.rows[0];
      return top ? modelKey(top) : undefined;
    }
    const id = initialGroupId(groups, value);
    const group = groups.find((g) => g.id === id);
    const row = group?.rows[entryRow(group.rows, value)];
    return row ? modelKey(row) : undefined;
  };
  const visible = new Set(shownGroups.flatMap((g) => g.rows.map(modelKey)));
  const active =
    highlight !== null &&
    (visible.has(highlight) || highlight === TOGGLE_ITEM || highlight === CLEAR_ITEM)
      ? highlight
      : (openingItem() ?? "");

  const jumpToGroup = (index: number) => {
    const group = shownGroups[index];
    const row = group?.rows[entryRow(group.rows, value)];
    if (!row) return;
    setHighlight(modelKey(row));
    setScrollTick((t) => t + 1);
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const jump = groupShortcutIndex(e);
    if (jump === null) return;
    // Claimed even past the last group, so Option+digit never types its symbol (¡, ™, …) into
    // the search box while the picker is up.
    e.preventDefault();
    jumpToGroup(jump);
  };

  const reset = useCallback(() => {
    setQuery("");
    setShowAll(false);
    setHighlight(null);
    setShown(false);
    setClosings((n) => n + 1);
  }, []);

  return {
    projectId,
    query,
    setQuery: (next: string) => {
      setQuery(next);
      // A new query starts on its best match.
      setHighlight(null);
    },
    showAll,
    setShowAll,
    searching,
    shown: shownGroups,
    hidden,
    noKeyedModel: !hasKeyedPickerModel(groups),
    scrollTick,
    reset,
    /** The Command root's props: no filtering of its own, the highlight held here, the ⌥ digits. */
    commandProps: {
      shouldFilter: false,
      loop: true,
      value: active,
      onValueChange: (next: string) => setHighlight(next),
      onKeyDown,
    },
  };
}

export type ModelPicker = ReturnType<typeof useModelPicker>;

/**
 * The picker's body inside its Command root: the search box, then the groups (or the matches)
 * and the two actions, or the no-key state. `onClose` closes the popup without a pick.
 */
export function ModelPickerBody({
  picker,
  value,
  defaultModel,
  onClear,
  clearLabel,
  onOpenModels,
  held,
  onClose,
}: Omit<ModelPickerOptions, "projectId" | "purpose" | "models"> & {
  picker: ModelPicker;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const listRef = useRef<HTMLDivElement>(null);
  const { query, searching, shown, hidden, showAll, scrollTick } = picker;
  const highlighted = picker.commandProps.value;

  // The opening and a group jump bring the highlight into view: the opening centres it, a jump
  // only nudges. Arrow keys scroll by the Command's own rule.
  const centred = useRef(false);
  const highlightedRef = useRef(highlighted);
  highlightedRef.current = highlighted;
  useEffect(() => {
    const list = listRef.current;
    if (!list || highlightedRef.current === "") return;
    const item = [...list.querySelectorAll<HTMLElement>("[cmdk-item]")].find(
      (el) => el.dataset.value === highlightedRef.current,
    );
    if (!item) return;
    // The kit's items scroll only while focus is inside them; the opening runs before it is.
    Element.prototype.scrollIntoView.call(item, {
      block: centred.current ? "nearest" : "center",
    });
    centred.current = true;
  }, [scrollTick]);

  const openModels = () => {
    onClose();
    if (onOpenModels) {
      onOpenModels();
      return;
    }
    if (picker.projectId) rememberProject(picker.projectId);
    void navigate("/models");
  };

  if (picker.noKeyedModel) {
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
          <Button size="sm" onClick={openModels}>
            {S.modelPicker.goToModels}
          </Button>
        </EmptyContent>
      </Empty>
    );
  }

  // Discounts follow the clock (off-peak tiers); one reading per render is as fresh as the rows
  // need.
  const now = new Date();
  const mod = isMacPlatform() ? "⌥" : "Alt+";
  const showToggle = hidden > 0 || showAll;
  return (
    <>
      <ModelSelectorInput
        autoFocus
        value={query}
        onValueChange={picker.setQuery}
        placeholder={S.models.searchPlaceholder}
        aria-label={S.models.searchPlaceholder}
        onKeyDown={(e) => {
          // Escape with text in the box empties it, and stops there (the kit's SearchInput rule).
          if (e.key !== "Escape" || e.nativeEvent.isComposing || query === "") return;
          e.preventDefault();
          e.stopPropagation();
          picker.setQuery("");
        }}
      />
      {held !== undefined && (
        <p className="px-3 pt-2 text-sm text-pretty text-muted-foreground">{held}</p>
      )}
      <ModelSelectorList ref={listRef}>
        <ModelSelectorEmpty>
          {searching ? S.models.noSearchResults : S.models.empty}
        </ModelSelectorEmpty>
        {shown.map((group, index) => (
          <ModelSelectorGroup
            key={group.id}
            heading={
              <span className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate">{group.provider.label}</span>
                {/* The jump is a keyboard's: a phone has no ⌥. */}
                {index < 9 && (
                  <Kbd className="max-sm:hidden">
                    {mod}
                    {index + 1}
                  </Kbd>
                )}
              </span>
            }
          >
            {group.rows.map((m) => (
              <ModelRow
                key={modelKey(m)}
                model={m}
                group={group}
                current={sameModelRef(m, value)}
                disabled={held !== undefined}
                tags={pickerRowTags(m, defaultModel, now)}
              />
            ))}
          </ModelSelectorGroup>
        ))}
        {(showToggle || onClear) && (
          <>
            <ModelSelectorSeparator />
            <ModelSelectorGroup>
              {showToggle && (
                // Models without a key: listed on request. It turns back off too, since the list
                // grows by every key-less group while it is on.
                <CommandItem value={TOGGLE_ITEM} onSelect={() => picker.setShowAll(!showAll)}>
                  <ShowAllGlyph showAll={showAll} />
                  {showAll
                    ? S.modelPicker.hideModelsWithoutKey
                    : S.models.showModelsWithoutKey(hidden)}
                </CommandItem>
              )}
              {onClear && (
                <CommandItem value={CLEAR_ITEM} onSelect={onClear}>
                  <XIcon />
                  {clearLabel ?? S.modelPicker.clearAssignment}
                </CommandItem>
              )}
            </ModelSelectorGroup>
          </>
        )}
      </ModelSelectorList>
    </>
  );
}

/** One model: its group's mark, its name, its marks and, without a key, the key icon. */
function ModelRow({
  model,
  group,
  current,
  disabled,
  tags,
}: {
  model: ModelInfo;
  group: PickerGroup<ModelInfo>;
  current: boolean;
  disabled: boolean;
  tags: ModelTag[];
}) {
  return (
    <ModelSelectorItem value={modelKey(model)} data-checked={current} disabled={disabled}>
      <ProviderMark id={group.id} label={group.provider.label} />
      {/* One line per model: the name stays whole (it wraps only when wider than the row by
          itself: two models that share a prefix must stay apart), the upstream id after it takes
          what is left and gives way first, and the marks follow on the same line, never wrapping. */}
      <ModelSelectorName wrap className={current ? "font-medium" : undefined}>
        {modelLabel(model)}
      </ModelSelectorName>
      {/* The upstream id, when the name is not it: the one place a picker shows it. */}
      {modelLabel(model) !== model.modelId && (
        <ModelSelectorItemId>{model.modelId}</ModelSelectorItemId>
      )}
      {tags.length > 0 && (
        <ModelSelectorBadges>
          {tags.map((tag) =>
            tag.title !== undefined ? (
              <Tooltip key={tag.key}>
                <TooltipTrigger render={<Badge variant={tagVariant(tag.tone)} />}>
                  {tag.label}
                </TooltipTrigger>
                <TooltipContent>{tag.title}</TooltipContent>
              </Tooltip>
            ) : (
              <Badge key={tag.key} variant={tagVariant(tag.tone)}>
                {tag.label}
              </Badge>
            ),
          )}
        </ModelSelectorBadges>
      )}
      {!hasConfiguredKey(model) && (
        <>
          <KeyRoundIcon aria-hidden="true" className="text-muted-foreground" />
          <span className="sr-only">{S.models.noKey}</span>
        </>
      )}
    </ModelSelectorItem>
  );
}

export interface ModelPickerModalProps extends ModelPickerOptions {
  open: boolean;
  onClose: () => void;
  /** Names the dialog for assistive tech ("Choose model", "Switch model"). */
  title: string;
  /** A row was chosen. The host closes the dialog (it owns `open`). */
  onPick: (m: ModelInfo) => void;
}

/** The picker with no trigger, as the kit's ModelSelectorDialog. */
export function ModelPickerModal({
  open,
  onClose,
  title,
  onPick,
  ...options
}: ModelPickerModalProps) {
  const picker = useModelPicker({ ...options, open });
  // A pick closes the dialog through the host, which owns `open`; the kit's own close right
  // after a pick is not a second, pick-less close.
  const picked = useRef(false);
  const byKey = new Map(options.models.map((m) => [modelKey(m), m]));
  return (
    <ModelSelectorDialog
      open={open}
      onOpenChange={(next) => {
        if (next) return;
        if (picked.current) picked.current = false;
        else onClose();
      }}
      onOpenChangeComplete={(next) => {
        if (!next) picker.reset();
      }}
      title={title}
      value={options.value ? modelKey(options.value) : ""}
      onValueChange={(key) => {
        const m = byKey.get(key);
        if (!m) return;
        picked.current = true;
        onPick(m);
      }}
      className="sm:max-w-xl"
    >
      <Command {...picker.commandProps}>
        <ModelPickerBody picker={picker} {...options} onClose={onClose} />
      </Command>
    </ModelSelectorDialog>
  );
}

/** Show or hide the models without a key: the next eye fades in where the last one stood. */
function ShowAllGlyph({ showAll }: { showAll: boolean }) {
  const box = useRef<HTMLSpanElement>(null);
  useSwapFade(box, showAll);
  return (
    <span ref={box} aria-hidden className="inline-flex shrink-0">
      {showAll ? <EyeOffIcon /> : <EyeIcon />}
    </span>
  );
}
