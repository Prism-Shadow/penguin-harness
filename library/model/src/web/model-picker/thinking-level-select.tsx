/**
 * The thinking-level picker the composer and the settings share, with the localized tier names:
 * the kit's Select, as the composer toolbar's select (PromptInputSelect, a quiet trigger with a
 * brain) or as a form field.
 */
import { BrainIcon } from "lucide-react";
import {
  PromptInputSelect,
  PromptInputSelectContent,
  PromptInputSelectItem,
  PromptInputSelectTrigger,
  PromptInputSelectValue,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import {
  SELECTABLE_THINKING_LEVELS,
  appliedLevel,
  isOnOffLadder,
  offersThinkingChoice,
  pickerLevelLabel,
  pickerLevels,
  type ThinkingRow,
} from "./thinking-level";

/** The localized Off / On names the label helpers take. */
export function thinkingOnOffNames(): { off: string; on: string } {
  return { off: S.chat.thinkingOff, on: S.chat.thinkingOn };
}

/**
 * A settled level's name on a model row, as that row's picker shows it: the level it applies as
 * there, by tier name, or Off / On for an on/off model; the raw value for anything unknown.
 */
export function thinkingLevelName(row: ThinkingRow | null | undefined, level: string): string {
  const shown = appliedLevel(row, level);
  return (
    pickerLevelLabel(S.chat.thinkingLevelNames, thinkingOnOffNames(), pickerLevels(row), shown) ??
    level
  );
}

/**
 * The thinking-level picker. With a model `row` it lists that model's levels and shows a stored
 * level as the level it applies as there; without one (or from an older server) it lists the
 * generic ladder. Renders nothing where the model has fewer than two levels to choose between.
 */
export function ThinkingLevelSelect({
  value,
  onChange,
  disabled,
  direction = "down",
  variant = "pill",
  storedLevel,
  row,
}: {
  /** The resolved level; null while its defaults are loading. */
  value: string | null;
  /** `sameUpstream`: the pick is the level a stored one the model does not list is shown as — written as picked, though the request sends what it sent before. */
  onChange: (level: string, sameUpstream?: boolean) => void;
  disabled: boolean;
  direction?: "down" | "up";
  variant?: "pill" | "form";
  /** A settings draft may return to its persisted legacy tier before saving (generic ladder only). */
  storedLevel?: string;
  /** The model row the level applies to; absent = no model to ask (the generic ladder). */
  row?: ThinkingRow | null;
}) {
  const listed = pickerLevels(row);
  const levels: readonly string[] =
    !row?.thinking && storedLevel === "none" ? [...SELECTABLE_THINKING_LEVELS, "none"] : listed;
  if (!offersThinkingChoice(levels)) return null;
  const onOff = thinkingOnOffNames();
  const names = S.chat.thinkingLevelNames;
  // A stored level the model does not list is shown as the one it applies as; the menu checks it.
  const applied = value === null ? null : appliedLevel(row, value);
  const label = applied === null ? "…" : (pickerLevelLabel(names, onOff, levels, applied) ?? "—");
  // Every pick is written as picked, so what is shown is what is stored. Picking the level a
  // stored one the model does not list is shown as sends what was sent before ("applies as"),
  // which the parent may use to skip its mid-chat confirm.
  const pick = (level: string) => {
    onChange(level, level === applied && applied !== value);
  };
  const items = levels.map((level) => ({
    value: level,
    label: isOnOffLadder(levels)
      ? level === "none"
        ? onOff.off
        : onOff.on
      : S.chat.thinkingLevelMenuName(names[level] ?? level, level),
  }));
  const common = {
    items,
    value: applied,
    onValueChange: (level: string | null) => {
      if (level !== null) pick(level);
    },
    disabled: disabled || value === null,
  };
  // What the trigger reads: the tier's short name ("—" for a value no tier names, "…" while
  // loading), never the menu's longer row.
  const shown = () => label;
  if (variant === "form") {
    return (
      <Select {...common}>
        <SelectTrigger aria-label={S.chat.thinkingLevel} className="w-full">
          <SelectValue>{shown}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }
  return (
    <PromptInputSelect {...common}>
      <PromptInputSelectTrigger aria-label={S.chat.thinkingLevel}>
        <BrainIcon />
        <PromptInputSelectValue>{shown}</PromptInputSelectValue>
      </PromptInputSelectTrigger>
      <PromptInputSelectContent
        side={direction === "up" ? "top" : "bottom"}
        align="end"
        alignItemWithTrigger={false}
      >
        {items.map((item) => (
          <PromptInputSelectItem key={item.value} value={item.value}>
            {item.label}
          </PromptInputSelectItem>
        ))}
      </PromptInputSelectContent>
    </PromptInputSelect>
  );
}

/**
 * The thinking level as the conversation composer's model label shows it (its short name, muted
 * after the model's), or undefined where the model offers no choice; "…" while it loads.
 */
export function thinkingLevelSuffix(
  row: ThinkingRow | null | undefined,
  value: string | null,
): string | undefined {
  const levels = pickerLevels(row);
  if (!offersThinkingChoice(levels)) return undefined;
  if (value === null) return "…";
  return (
    pickerLevelLabel(
      S.chat.thinkingLevelNames,
      thinkingOnOffNames(),
      levels,
      appliedLevel(row, value),
    ) ?? "—"
  );
}

/**
 * The thinking level as a row of choices, at the foot of the model picker the composer's one label
 * opens (model-select.tsx, "plain"): the model's levels by their short names. A pick reports as
 * ThinkingLevelSelect's does. Nothing where the model offers no choice.
 */
export function ThinkingLevelChoices({
  value,
  onChange,
  disabled,
  row,
}: {
  value: string | null;
  onChange: (level: string, sameUpstream?: boolean) => void;
  disabled: boolean;
  row?: ThinkingRow | null;
}) {
  const levels = pickerLevels(row);
  if (!offersThinkingChoice(levels)) return null;
  const onOff = thinkingOnOffNames();
  const applied = value === null ? null : appliedLevel(row, value);
  return (
    <div className="flex min-w-0 grow flex-wrap items-center gap-x-3 gap-y-1.5 ps-2.5 pe-1">
      <span className="shrink-0 grow-9999 text-sm text-muted-foreground">
        {S.chat.thinkingLevel}
      </span>
      <Segmented
        size="sm"
        aria-label={S.chat.thinkingLevel}
        value={applied ?? ""}
        onValueChange={(level: string) => {
          if (level) onChange(level, level === applied && applied !== value);
        }}
        disabled={disabled || value === null}
        className="grow"
      >
        {levels.map((level) => (
          <SegmentedItem key={level} value={level}>
            {pickerLevelLabel(S.chat.thinkingLevelNames, onOff, levels, level) ?? level}
          </SegmentedItem>
        ))}
      </Segmented>
    </div>
  );
}
