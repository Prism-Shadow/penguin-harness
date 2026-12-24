/**
 * A list field's structured editor: one row per entry, each row an input box (a free-text
 * line) or a select (a choice from the field's declared `items.options`), with compact row
 * buttons to move an entry up or down and to delete it, plus an Add button below.
 *
 * The draft holds the entries as a string array (empty rows included while being typed);
 * on save the server receives the trimmed, de-duplicated string array.
 */
import type { PluginConfigField } from "@prismshadow/penguin-library-plugin/types";
import {
  Button,
  FieldDescription,
  FieldError,
  FieldLegend,
  FieldSet,
  InfoPopover,
  Input,
  cn,
} from "@prismshadow/penguin-kit";
import { ChevronDownIcon, ChevronUpIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { localizedText, S } from "@prismshadow/penguin-web/internal";
import type { Locale } from "@prismshadow/penguin-web/internal";
import { OptionSelect } from "./plugin-config-parts";
import { IconAction } from "./settings-kit";

/** Reads the draft as the list of lines on screen: a string array, or a newline-joined string. */
export function listLinesOf(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === "string");
  if (typeof value === "string" && value !== "") return value.split("\n");
  return [];
}

export function ConfigListEditor({
  field,
  value,
  error,
  errorLine,
  errorId,
  disabled,
  locale,
  optional,
  onChange,
  bare = false,
}: {
  field: PluginConfigField;
  /** The draft as the card holds it: a string array of entries on screen. */
  value: unknown;
  error: string | undefined;
  /** The line the error is about: it is said right under it, as `errorId`. */
  errorLine?: number;
  errorId?: string;
  disabled: boolean;
  locale: Locale;
  optional: boolean;
  onChange: (value: unknown) => void;
  /** The settings row above names the list and carries its line and error: draw the lines alone. */
  bare?: boolean;
}) {
  const localized = (en: string | undefined, zh: string | undefined) =>
    en === undefined ? undefined : localizedText(locale, en, zh);
  const label = localized(field.title, field.titleZh) ?? "";
  const info = localized(field.description, field.descriptionZh);
  const hint = localized(field.hint, field.hintZh);
  const options = field.items?.options;
  const lines = listLinesOf(value);
  const set = (next: string[]) => onChange(next);
  const move = (index: number, delta: number) => {
    const next = [...lines];
    const [row] = next.splice(index, 1);
    next.splice(index + delta, 0, row!);
    set(next);
  };
  const add = () => {
    if (options !== undefined) {
      const nextChoice =
        options.find((o) => !lines.includes(o.value))?.value ?? options[0]?.value ?? "";
      set([...lines, nextChoice]);
      return;
    }
    set([...lines, ""]);
  };
  const cap = field.maxItems ?? Infinity;
  return (
    // min-w-0: a fieldset is as wide as its widest line by default, which ran a list of long
    // choices past a narrow card.
    <FieldSet data-invalid={error !== undefined || undefined} className="min-w-0 gap-2">
      {!bare && label !== "" && (
        <FieldLegend variant="label" optional={optional} className="flex items-center gap-2">
          {label}
          {info !== undefined && <InfoPopover subject={label}>{info}</InfoPopover>}
        </FieldLegend>
      )}
      <div className="flex flex-col gap-2">
        {lines.map((line, index) => (
          // A choice is read by its whole name: where the row is too narrow for it, its buttons go
          // under it. A typed line scrolls in its box and keeps them beside it.
          <div
            key={index}
            className={cn(
              "flex flex-wrap justify-end gap-1",
              // The buttons stay beside the box, not beside the box and the words under it.
              index === errorLine ? "items-start" : "items-center",
            )}
          >
            <div className={cn("min-w-0 grow", options === undefined ? "basis-32" : "basis-72")}>
              {options === undefined ? (
                <Input
                  {...(index === errorLine
                    ? { "aria-invalid": true, "aria-describedby": errorId }
                    : {})}
                  value={line}
                  placeholder={field.placeholder ?? ""}
                  disabled={disabled}
                  aria-label={`${label} ${index + 1}`}
                  onChange={(e) => {
                    const next = [...lines];
                    next[index] = e.target.value;
                    set(next);
                  }}
                />
              ) : (
                <OptionSelect
                  {...(index === errorLine
                    ? { "aria-invalid": true, "aria-describedby": errorId }
                    : {})}
                  value={line}
                  disabled={disabled}
                  aria-label={`${label} ${index + 1}`}
                  onChange={(value) => {
                    const next = [...lines];
                    next[index] = value;
                    set(next);
                  }}
                  options={options.map((option) => ({
                    value: option.value,
                    label: localized(option.title, option.titleZh) ?? option.value,
                    // A choice another row already holds cannot be picked twice.
                    ...(lines.some((l, i) => i !== index && l === option.value)
                      ? { disabled: true }
                      : {}),
                  }))}
                />
              )}
              {index === errorLine && (
                <FieldError id={errorId} className="mt-1 text-xs wrap-anywhere">
                  {error}
                </FieldError>
              )}
            </div>
            {/* Together, on the line or under it: never one arrow left beside the name. */}
            <div className="flex min-h-8 items-center gap-1">
              {lines.length > 1 && (
                <>
                  <IconAction
                    label={S.settings.pluginListMoveUp}
                    disabled={disabled || index === 0}
                    onClick={() => move(index, -1)}
                    className="shrink-0 text-muted-foreground"
                  >
                    <ChevronUpIcon />
                  </IconAction>
                  <IconAction
                    label={S.settings.pluginListMoveDown}
                    disabled={disabled || index === lines.length - 1}
                    onClick={() => move(index, 1)}
                    className="shrink-0 text-muted-foreground"
                  >
                    <ChevronDownIcon />
                  </IconAction>
                </>
              )}
              <IconAction
                label={S.settings.pluginListRemove}
                disabled={disabled}
                onClick={() => set(lines.filter((_, i) => i !== index))}
                className="shrink-0 text-muted-foreground"
              >
                <Trash2Icon />
              </IconAction>
            </div>
          </div>
        ))}
        <div>
          <Button variant="outline" disabled={disabled || lines.length >= cap} onClick={add}>
            <PlusIcon />
            {S.settings.pluginListAdd}
          </Button>
        </div>
      </div>
      {!bare &&
        errorLine === undefined &&
        (error !== undefined ? (
          <FieldError>{error}</FieldError>
        ) : (
          hint !== undefined && <FieldDescription>{hint}</FieldDescription>
        ))}
    </FieldSet>
  );
}
