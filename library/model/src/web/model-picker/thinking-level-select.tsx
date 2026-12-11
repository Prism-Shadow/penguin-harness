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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import { SELECTABLE_THINKING_LEVELS, thinkingLevelLabel } from "./thinking-level";

export function ThinkingLevelSelect({
  value,
  onChange,
  disabled,
  direction = "down",
  variant = "pill",
  storedLevel,
}: {
  /** The resolved level; null while its defaults are loading. */
  value: string | null;
  onChange: (level: string) => void;
  disabled: boolean;
  direction?: "down" | "up";
  variant?: "pill" | "form";
  /** A settings draft may return to its persisted legacy tier before saving. */
  storedLevel?: string;
}) {
  const label =
    value === null ? "…" : (thinkingLevelLabel(S.chat.thinkingLevelNames, value) ?? "—");
  const levels: readonly string[] =
    storedLevel === "none" ? [...SELECTABLE_THINKING_LEVELS, "none"] : SELECTABLE_THINKING_LEVELS;
  const items = levels.map((level) => ({
    value: level,
    label: S.chat.thinkingLevelMenuName(S.chat.thinkingLevelNames[level] ?? level, level),
  }));
  const common = {
    items,
    value: value ?? null,
    onValueChange: (level: string | null) => {
      if (level !== null) onChange(level);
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
