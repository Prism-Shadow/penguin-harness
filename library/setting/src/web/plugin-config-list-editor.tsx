/**
 * A list field's editor: a box or a select per entry, buttons to move one up or down and to delete
 * it, and Add below. The settings row above names the list and carries its line and error.
 */
import type { PluginConfigField } from "@prismshadow/penguin-library-plugin/types";
import { Button, FieldError, FieldSet, Input, cn } from "@prismshadow/penguin-kit";
import { ChevronDownIcon, ChevronUpIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { S } from "@prismshadow/penguin-web/internal";
import type { Locale } from "@prismshadow/penguin-web/internal";
import { OptionSelect, pluginWords } from "./plugin-config-parts";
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
  onChange,
}: {
  field: PluginConfigField;
  /** The draft as the card holds it: a string array of entries on screen. */
  value: unknown;
  error: string | undefined;
  /** The line the error is about: it is said right under it, as `errorId`. */
  errorLine?: number | undefined;
  errorId: string;
  disabled: boolean;
  locale: Locale;
  onChange: (value: unknown) => void;
}) {
  const say = pluginWords(locale);
  const label = say(field.title, field.titleZh);
  const options = field.items?.options;
  const lines = listLinesOf(value);
  const set = (index: number, line: string) => onChange(lines.with(index, line));
  const move = (index: number, delta: number) => {
    const next = [...lines];
    const [row] = next.splice(index, 1);
    next.splice(index + delta, 0, row!);
    onChange(next);
  };
  const fresh = () =>
    options === undefined
      ? ""
      : ((options.find((o) => !lines.includes(o.value)) ?? options[0])?.value ?? "");
  const cap = field.maxItems ?? Infinity;
  return (
    // min-w-0: a fieldset is as wide as its widest line by default, which ran a list of long
    // choices past a narrow card.
    <FieldSet data-invalid={error !== undefined || undefined} className="min-w-0 gap-2">
      <div className="flex flex-col gap-2">
        {lines.map((line, index) => {
          const wrong =
            index === errorLine ? { "aria-invalid": true, "aria-describedby": errorId } : {};
          return (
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
                    {...wrong}
                    value={line}
                    placeholder={field.placeholder ?? ""}
                    disabled={disabled}
                    aria-label={`${label} ${index + 1}`}
                    onChange={(e) => set(index, e.target.value)}
                  />
                ) : (
                  <OptionSelect
                    {...wrong}
                    value={line}
                    disabled={disabled}
                    aria-label={`${label} ${index + 1}`}
                    onChange={(value) => set(index, value)}
                    options={options.map((option) => ({
                      value: option.value,
                      label: say(option.title, option.titleZh) ?? option.value,
                      // A choice another row already holds cannot be picked twice.
                      disabled: lines.some((l, i) => i !== index && l === option.value),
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
                  onClick={() => onChange(lines.toSpliced(index, 1))}
                  className="shrink-0 text-muted-foreground"
                >
                  <Trash2Icon />
                </IconAction>
              </div>
            </div>
          );
        })}
        <div>
          <Button
            variant="outline"
            disabled={disabled || lines.length >= cap}
            onClick={() => onChange([...lines, fresh()])}
          >
            <PlusIcon />
            {S.settings.pluginListAdd}
          </Button>
        </div>
      </div>
    </FieldSet>
  );
}
