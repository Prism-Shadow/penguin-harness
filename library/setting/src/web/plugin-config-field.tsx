/**
 * One field of a settings group, drawn from its declared type: a text box, a password box with
 * the stored value's mask and a clear box, a switch (held where one position is not supported
 * here), a number box, a select (its options this machine cannot honour greyed out with the
 * reason), a list of lines, or a table (plugin-config-table.tsx). It shows the draft it is
 * handed and reports each edit; the page owns the drafts, the errors and what a change sets in
 * motion.
 */
import type {
  PluginConfigEntry,
  PluginConfigField,
} from "@prismshadow/penguin-library-plugin/types";
import { useId, type ReactNode } from "react";
import {
  Checkbox,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
  PasswordInput,
} from "@prismshadow/penguin-kit";
import { S, localizedText, type Locale } from "@prismshadow/penguin-web/internal";
import { ConfigTable } from "./plugin-config-table";
import { ConfigListEditor } from "./plugin-config-list-editor";
import { OptionSelect } from "./plugin-config-parts";
import type { TableDraft } from "./plugin-config-draft";
import { SwitchField } from "./settings-kit";

export function ConfigField({
  entry,
  name,
  field,
  value,
  error,
  tableErrors,
  choice,
  onChoice,
  clearing,
  onChange,
  onClearingChange,
  disabled,
  locale,
}: {
  entry: PluginConfigEntry;
  name: string;
  field: PluginConfigField;
  /** The field's draft: a string as typed, a boolean, a list as its lines, a table's cells. */
  value: unknown;
  error: string | undefined;
  /** A table's refused cells, each named `<field>.<row>.<column>` by the server. */
  tableErrors: string[];
  /** A table's single-choice column: the chosen row as drafted, and its setter. */
  choice?: unknown;
  onChoice?: (row: string) => void;
  /** A secret field: whether the next save drops the stored value. */
  clearing: boolean;
  onChange: (value: unknown) => void;
  onClearingChange: (on: boolean) => void;
  disabled: boolean;
  locale: Locale;
}) {
  const localized = (en: string | undefined, zh: string | undefined) =>
    en === undefined ? undefined : localizedText(locale, en, zh);
  const label = localized(field.title, field.titleZh) ?? name;
  // What the field means sits behind a "?" beside its title; the shape a value must take (the
  // hint) stays on screen, since it is read while typing.
  const info = localized(field.description, field.descriptionZh);
  const hint = localized(field.hint, field.hintZh);
  const id = useId();
  const clearId = useId();
  const invalid = error !== undefined;
  // The server falls back to a default before enforcing required. Toggles, closed choices
  // and table rows always hold a value, so only mark the controls that can be left blank.
  const optional = field.required !== true || field.default !== undefined;
  /** A typed field: its label with the "?", the control, and under it the error, else the hint. */
  const framed = (control: ReactNode, markOptional = false) => (
    <Field key={name} data-invalid={invalid || undefined}>
      <FieldLabel htmlFor={id} info={info} optional={markOptional}>
        {label}
      </FieldLabel>
      {control}
      {invalid ? (
        <FieldError>{error}</FieldError>
      ) : (
        hint !== undefined && <FieldDescription>{hint}</FieldDescription>
      )}
    </Field>
  );
  switch (field.type) {
    case "table": {
      const table = (value as TableDraft | undefined) ?? {
        rows: {},
        added: {},
        order: [],
      };
      return (
        <ConfigTable
          key={name}
          entry={entry}
          name={name}
          field={field}
          table={table}
          onChange={onChange}
          errors={tableErrors}
          choice={choice}
          {...(onChoice !== undefined ? { onChoice } : {})}
          disabled={disabled}
          locale={locale}
        />
      );
    }
    case "enum":
      return framed(
        <OptionSelect
          id={id}
          aria-invalid={invalid}
          value={typeof value === "string" ? (value as string) : ""}
          disabled={disabled}
          onChange={(next) => onChange(next)}
          options={(field.options ?? []).map((option) => {
            // An option this machine cannot honour stays listed, greyed out, with the reason.
            const off = entry.unavailable?.find(
              (u) => u.field === name && u.value === option.value,
            );
            const title = localized(option.title, option.titleZh);
            return {
              value: option.value,
              label:
                off === undefined
                  ? (title ?? option.value)
                  : S.settings.pluginOptionUnavailable(
                      title ?? option.value,
                      localized(off.reason, off.reasonZh) ?? off.reason,
                    ),
              ...(off !== undefined ? { disabled: true } : {}),
            };
          })}
        />,
      );
    case "list":
      return (
        <ConfigListEditor
          key={name}
          field={field}
          value={value}
          error={error}
          disabled={disabled}
          locale={locale}
          optional={optional}
          onChange={onChange}
        />
      );
    case "boolean": {
      // A position this machine cannot honour ("true" / "false") is named under the switch, and
      // the switch is held at the other one — unless it already stands there (a backend went
      // away since), where it stays movable so the setting can be put right. A switch has no
      // value to type, so a manifest's hint on it is explanation too: it joins the description
      // behind the "?", and the only line under the switch is that held position.
      const off = entry.unavailable?.find(
        (u) => u.field === name && (u.value === "true" || u.value === "false"),
      );
      const position = off?.value === "true";
      const locked =
        off === undefined
          ? undefined
          : S.settings.pluginPositionUnavailable(
              position ? S.settings.pluginPositionOn : S.settings.pluginPositionOff,
              localized(off.reason, off.reasonZh) ?? off.reason,
            );
      const explained = [info, hint].filter((h) => h !== undefined).join(" ");
      return (
        <SwitchField
          key={name}
          label={label}
          {...(locked !== undefined ? { description: locked } : {})}
          {...(explained !== "" ? { info: explained } : {})}
          checked={value === true}
          onChange={onChange}
          disabled={disabled || (off !== undefined && (value === true) !== position)}
        />
      );
    }
    case "secret": {
      const masked = typeof entry.values[name] === "string" ? (entry.values[name] as string) : "";
      const typed = typeof value === "string" ? (value as string) : "";
      return (
        <Field key={name} data-invalid={invalid || undefined}>
          <FieldLabel htmlFor={id} info={info} optional={optional}>
            {label}
          </FieldLabel>
          <PasswordInput
            id={id}
            aria-invalid={invalid}
            value={typed}
            placeholder={
              masked !== "" ? S.settings.pluginSecretKeepHint : (field.placeholder ?? "")
            }
            disabled={disabled}
            autoComplete="off"
            onChange={(e) => onChange(e.target.value)}
          />
          {invalid ? (
            <FieldError>{error}</FieldError>
          ) : (
            hint !== undefined && <FieldDescription>{hint}</FieldDescription>
          )}
          {masked !== "" && typed === "" && (
            // What is stored, as its mask, and the instruction to drop it on the next Save.
            <Field orientation="horizontal" className="flex-wrap gap-x-3 gap-y-1">
              <FieldDescription className="font-mono">{masked}</FieldDescription>
              <Checkbox
                id={clearId}
                checked={clearing}
                disabled={disabled}
                onCheckedChange={(on) => onClearingChange(on)}
              />
              <FieldLabel htmlFor={clearId} className="font-normal">
                {S.settings.pluginSecretClear}
              </FieldLabel>
            </Field>
          )}
        </Field>
      );
    }
    case "number":
      return framed(
        <Input
          id={id}
          aria-invalid={invalid}
          type="number"
          value={typeof value === "string" ? (value as string) : ""}
          placeholder={field.placeholder ?? ""}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
        />,
        optional,
      );
    default:
      return framed(
        <Input
          id={id}
          aria-invalid={invalid}
          value={typeof value === "string" ? (value as string) : ""}
          placeholder={field.placeholder ?? ""}
          disabled={disabled}
          autoComplete="off"
          onChange={(e) => onChange(e.target.value)}
        />,
        optional,
      );
  }
}
