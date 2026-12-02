/** The composer and settings share the same thinking-level menu and localized tier names. */
import { useState } from "react";
import { FormPicker, ICONS, MenuSelect, MenuSelectBody } from "@prismshadow/penguin-ui";
import type { MenuSelectOption } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";
import { SELECTABLE_THINKING_LEVELS, thinkingLevelLabel } from "./thinking-level";

export function ThinkingLevelSelect({
  value,
  onChange,
  disabled,
  direction = "down",
  variant = "pill",
  storedLevel,
  supportedLevels,
  defaultOption,
  emptyLabel,
}: {
  /** The resolved level; null while its defaults are loading; "" when unset / following provider default. */
  value: string | null;
  onChange: (level: string) => void;
  disabled: boolean;
  direction?: "down" | "up";
  variant?: "pill" | "form";
  /** A settings draft may return to its persisted legacy tier before saving. */
  storedLevel?: string;
  /** Active model's supported thinking levels (`[]` disables the control; `undefined` offers all selectable levels). */
  supportedLevels?: readonly string[];
  /** Optional reset/unset item prepended to the menu (e.g. `{ value: "", label: S.chat.thinkingResetToDefault }`). */
  defaultOption?: { value: string; label: string };
  /** Trigger label when `value === ""` (defaults to `S.chat.thinkingDefault`). */
  emptyLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const unsupported = supportedLevels !== undefined && supportedLevels.length === 0;
  const baseLevels: readonly string[] =
    supportedLevels !== undefined
      ? SELECTABLE_THINKING_LEVELS.filter((level) => supportedLevels.includes(level))
      : SELECTABLE_THINKING_LEVELS;
  const levels: readonly string[] =
    storedLevel && supportedLevels === undefined && !baseLevels.includes(storedLevel)
      ? [...baseLevels, storedLevel]
      : baseLevels;
  const label = unsupported
    ? "—"
    : value === null
      ? "…"
      : value === ""
        ? (emptyLabel ?? S.chat.thinkingDefault)
        : (thinkingLevelLabel(S.chat.thinkingLevelNames, value) ?? "—");
  const options: MenuSelectOption<string>[] = [
    ...(defaultOption ? [{ value: defaultOption.value, label: defaultOption.label }] : []),
    ...levels.map((level) => ({
      value: level,
      label: S.chat.thinkingLevelMenuName(S.chat.thinkingLevelNames[level] ?? level, level),
    })),
  ];
  const isDisabled = disabled || value === null || unsupported;
  if (variant === "form") {
    return (
      <FormPicker
        open={open}
        setOpen={setOpen}
        label={label}
        ariaLabel={S.chat.thinkingLevel}
        disabled={isDisabled}
        menuClass="w-max min-w-36"
      >
        <MenuSelectBody
          title={S.chat.thinkingLevel}
          options={options}
          value={value}
          onPick={(level) => {
            setOpen(false);
            onChange(level);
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
        caret: !unsupported,
        ariaLabel: S.chat.thinkingLevel,
        tooltip: unsupported
          ? S.chat.thinkingUnsupportedModel
          : `${S.chat.thinkingLevel}：${label}`,
        disabled: isDisabled,
      }}
      title={S.chat.thinkingLevel}
      options={options}
      value={value}
      onChange={onChange}
      direction={direction}
      align="right"
    />
  );
}
