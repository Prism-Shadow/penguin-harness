/** The composer and settings share the same thinking-level menu and localized tier names. */
import { useState } from "react";
import { FormPicker, ICONS, MenuSelect, MenuSelectBody } from "@prismshadow/penguin-ui";
import type { MenuSelectOption } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";
import {
  SELECTABLE_THINKING_LEVELS,
  appliedLevel,
  isOnOffLadder,
  offersThinkingChoice,
  pickerLevelLabel,
  pickerLevels,
  rowLevelNames,
  type ThinkingRow,
} from "./thinking-level";

/** The localized Off / On / Minimal names the label helpers take. */
export function thinkingOnOffNames(): { off: string; on: string; minimal: string } {
  return { off: S.chat.thinkingOff, on: S.chat.thinkingOn, minimal: S.chat.thinkingMinimal };
}

/**
 * A settled level's name on a model row, as that row's picker shows it: the level it applies as
 * there, by tier name (`none` as Minimal where it is the least effort), or Off / On for an on/off
 * model; the raw value for anything unknown.
 */
export function thinkingLevelName(row: ThinkingRow | null | undefined, level: string): string {
  const shown = appliedLevel(row, level);
  return (
    pickerLevelLabel(
      S.chat.thinkingLevelNames,
      thinkingOnOffNames(),
      pickerLevels(row),
      shown,
      row,
    ) ?? level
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
  onChange: (level: string) => void;
  disabled: boolean;
  direction?: "down" | "up";
  variant?: "pill" | "form";
  /** A settings draft may return to its persisted legacy tier before saving (generic ladder only). */
  storedLevel?: string;
  /** The model row the level applies to; absent = no model to ask (the generic ladder). */
  row?: ThinkingRow | null;
}) {
  const [open, setOpen] = useState(false);
  const listed = pickerLevels(row);
  const levels: readonly string[] =
    !row?.thinking && storedLevel === "none" ? [...SELECTABLE_THINKING_LEVELS, "none"] : listed;
  if (!offersThinkingChoice(levels)) return null;
  const onOff = thinkingOnOffNames();
  const names = rowLevelNames(S.chat.thinkingLevelNames, onOff.minimal, row);
  // A stored level the model does not list is shown as the one it applies as; the menu checks it.
  const shown = value === null ? null : appliedLevel(row, value);
  const label =
    shown === null
      ? "…"
      : (pickerLevelLabel(S.chat.thinkingLevelNames, onOff, levels, shown, row) ?? "—");
  // Picking the level shown for a stored level the model does not list changes nothing upstream
  // (that is what "applies as" means), so it writes nothing — and asks no mid-chat confirm.
  const pick = (level: string) => {
    if (level === shown && shown !== value) return;
    onChange(level);
  };
  const options: MenuSelectOption<string>[] = levels.map((level) => ({
    value: level,
    label: isOnOffLadder(levels, row)
      ? level === "none"
        ? onOff.off
        : onOff.on
      : S.chat.thinkingLevelMenuName(names[level] ?? level, level),
  }));
  if (variant === "form") {
    return (
      <FormPicker
        open={open}
        setOpen={setOpen}
        label={label}
        ariaLabel={S.chat.thinkingLevel}
        disabled={disabled || value === null}
        menuClass="w-max min-w-36"
      >
        <MenuSelectBody
          title={S.chat.thinkingLevel}
          options={options}
          value={shown}
          onPick={(level) => {
            setOpen(false);
            pick(level);
          }}
        />
      </FormPicker>
    );
  }
  return (
    <MenuSelect<string>
      trigger={{
        glyph: ICONS.sparkle,
        label,
        caret: true,
        ariaLabel: S.chat.thinkingLevel,
        tooltip: `${S.chat.thinkingLevel}：${label}`,
        disabled: disabled || value === null,
      }}
      title={S.chat.thinkingLevel}
      options={options}
      value={shown}
      onChange={pick}
      direction={direction}
      align="right"
    />
  );
}
