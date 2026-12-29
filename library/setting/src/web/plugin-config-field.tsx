/**
 * One field of a settings group as a row of the group's card, drawn from its declared type: an icon
 * tile, its name, what it means and the shape its value takes, and its control at the end. A list's
 * or a table's editor is across the card under its row. It shows the draft it is handed and reports
 * each edit (plugin-config-card.tsx keeps them).
 */
import type {
  PluginConfigEntry,
  PluginConfigField,
} from "@prismshadow/penguin-library-plugin/types";
import { useId, type ReactNode } from "react";
import { Checkbox, Input, PasswordInput, cn, useKitStrings } from "@prismshadow/penguin-kit";
import {
  CloudDownloadIcon,
  HashIcon,
  KeyRoundIcon,
  LibraryIcon,
  ListChecksIcon,
  ListIcon,
  PackageIcon,
  TableIcon,
  TextCursorInputIcon,
  ToggleLeftIcon,
} from "kubai-icons-react/line";
import { S, type Locale } from "@prismshadow/penguin-web/internal";
import { ConfigTable } from "./plugin-config-table";
import { ConfigListEditor } from "./plugin-config-list-editor";
import { OptionSelect, pluginWords } from "./plugin-config-parts";
import { fieldAnchor, type TableDraft } from "./plugin-config-draft";
import {
  type RowIcon,
  SettingsBlock,
  SettingsRow,
  SettingsSwitchRow,
  rowDescribedBy,
  sentences,
} from "./settings-kit";

/** What a field of the host's own groups is about: `<group>.<field>`, as the server names them. */
const FIELD_ICONS: Readonly<Record<string, RowIcon>> = {
  "plugin-sources.npmRegistry": PackageIcon,
  "plugin-index.sources": LibraryIcon,
  "plugin-mirrors.mirrors": CloudDownloadIcon,
};

/**
 * Fields whose explanation is longer than a phone's screen in large text: the row keeps its first
 * sentence and the rest is behind the "?". Only where the rest warns of nothing.
 */
const FIRST_SENTENCE: ReadonlySet<string> = new Set(["plugin-index.sources"]);

/** A text's first sentence, and what follows it, if anything does. */
export function firstSentence(text: string, locale: Locale): [string, string | undefined] {
  const [first] = new Intl.Segmenter(locale, { granularity: "sentence" }).segment(text);
  const end = first?.segment.length ?? text.length;
  const rest = text.slice(end).trim();
  return [text.slice(0, end).trim(), rest === "" ? undefined : rest];
}

/** A field's name, with the kit's muted "(optional)" after it when it may be left blank. */
function Named({ label, optional }: { label: string; optional: boolean }) {
  const t = useKitStrings();
  if (!optional) return <>{label}</>;
  return (
    <>
      {label}{" "}
      <span data-slot="field-optional" className="text-muted-foreground">
        {t.optional}
      </span>
    </>
  );
}

interface BlockLook {
  markOptional?: boolean;
  className?: string;
  error?: string | undefined;
}

export function ConfigField({
  entry,
  name,
  field,
  value,
  error,
  errorLine,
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
  /** A list's line the error is about: it stands there, not under the field's name. */
  errorLine?: number | undefined;
  /** A table's refused cells, each named `<field>.<row>.<column>` by the server. */
  tableErrors: string[];
  /** A table's single-choice column: the chosen row as drafted, and its setter. */
  choice?: unknown;
  onChoice?: ((row: string) => void) | undefined;
  /** A secret field: whether the next save drops the stored value. */
  clearing: boolean;
  onChange: (value: unknown) => void;
  onClearingChange: (on: boolean) => void;
  disabled: boolean;
  locale: Locale;
}) {
  const say = pluginWords(locale);
  const label = say(field.title, field.titleZh) ?? name;
  // What the field means, then the shape a value must take, both under its name.
  const info = say(field.description, field.descriptionZh);
  const hint = say(field.hint, field.hintZh);
  const [first, rest] =
    info !== undefined && FIRST_SENTENCE.has(`${entry.name}.${name}`)
      ? firstSentence(info, locale)
      : [info, undefined];
  const description = sentences(first, hint) || undefined;
  const id = useId();
  const clearId = useId();
  const invalid = error !== undefined;
  const rowId = `${id}-row`;
  /** What every typed control carries: its row's lines, and its error while there is one. */
  const a11y = (status = false) => ({
    id,
    disabled,
    "aria-invalid": invalid,
    "aria-describedby": rowDescribedBy(rowId, { description, status, error }),
    "aria-errormessage": invalid ? `${rowId}-error` : undefined,
  });
  const typed = typeof value === "string" ? value : "";
  // The server falls back to a default before enforcing required. Toggles, closed choices
  // and table rows always hold a value, so only mark the controls that can be left blank.
  const optional = field.required !== true || field.default !== undefined;
  const anchor = fieldAnchor(entry.name, name);
  const own = FIELD_ICONS[`${entry.name}.${name}`];
  /** A typed field's row: its name, its line, the control at the end, an error under the name. */
  const row = (
    kind: RowIcon,
    control: ReactNode,
    { markOptional = optional, status }: { markOptional?: boolean; status?: ReactNode } = {},
  ) => (
    <SettingsRow
      key={name}
      rowId={rowId}
      anchor={anchor}
      icon={own ?? kind}
      label={<Named label={label} optional={markOptional} />}
      labelFor={id}
      description={description}
      status={status}
      error={error}
    >
      {control}
    </SettingsRow>
  );
  const box = (control: ReactNode) => (
    <div className="w-64 max-w-full @max-md:w-full">{control}</div>
  );
  /** A list's or a table's row naming it, with its editor across the card under it. */
  const block = (
    kind: RowIcon,
    editor: ReactNode,
    { markOptional = false, className = "", error: said }: BlockLook = {},
  ) => (
    <div key={name} data-plugin-field={name}>
      <SettingsRow
        anchor={anchor}
        icon={own ?? kind}
        // The card puts the focus on the name when the line edited is gone.
        label={
          <span data-plugin-field-name tabIndex={-1}>
            <Named label={label} optional={markOptional} />
          </span>
        }
        info={rest}
        subject={label}
        description={description}
        error={said}
        descriptionClassName="text-pretty"
      />
      <SettingsBlock className={cn("pt-0", className)}>{editor}</SettingsBlock>
    </div>
  );
  switch (field.type) {
    case "table":
      return block(
        TableIcon,
        <ConfigTable
          entry={entry}
          name={name}
          field={field}
          table={(value as TableDraft | undefined) ?? { rows: {}, added: {}, order: [] }}
          onChange={onChange}
          errors={tableErrors}
          choice={choice}
          onChoice={onChoice}
          disabled={disabled}
          locale={locale}
        />,
        { className: "overflow-x-auto" },
      );
    case "enum":
      return row(
        ListChecksIcon,
        <OptionSelect
          variant="plain"
          {...a11y()}
          value={typed}
          onChange={onChange}
          options={(field.options ?? []).map((option) => {
            // An option this machine cannot honour stays listed, greyed out, with the reason.
            const off = entry.unavailable?.find(
              (u) => u.field === name && u.value === option.value,
            );
            const title = say(option.title, option.titleZh);
            return {
              value: option.value,
              label:
                off === undefined
                  ? (title ?? option.value)
                  : S.settings.pluginOptionUnavailable(
                      title ?? option.value,
                      say(off.reason, off.reasonZh) ?? off.reason,
                    ),
              disabled: off !== undefined,
            };
          })}
        />,
        { markOptional: false },
      );
    case "list":
      return block(
        ListIcon,
        <ConfigListEditor
          field={field}
          value={value}
          error={error}
          errorLine={errorLine}
          errorId={`${rowId}-error`}
          disabled={disabled}
          locale={locale}
          onChange={onChange}
        />,
        { markOptional: optional, error: errorLine === undefined ? error : undefined },
      );
    case "boolean": {
      // The switch is held at the position this machine can honour, unless it already stands at the
      // other one (a backend went away since): there it stays movable, to be put right.
      const off = entry.unavailable?.find(
        (u) => u.field === name && (u.value === "true" || u.value === "false"),
      );
      const position = off?.value === "true";
      const locked =
        off === undefined
          ? undefined
          : S.settings.pluginPositionUnavailable(
              position ? S.settings.pluginPositionOn : S.settings.pluginPositionOff,
              say(off.reason, off.reasonZh) ?? off.reason,
            );
      return (
        <SettingsSwitchRow
          key={name}
          anchor={anchor}
          icon={own ?? ToggleLeftIcon}
          label={label}
          description={description}
          status={locked}
          checked={value === true}
          onChange={onChange}
          disabled={disabled || (off !== undefined && (value === true) !== position)}
        />
      );
    }
    case "secret": {
      const stored = entry.values[name];
      const masked = typeof stored === "string" ? stored : "";
      const shown = masked !== "" && typed === "";
      return row(
        KeyRoundIcon,
        box(
          <PasswordInput
            {...a11y(shown)}
            value={typed}
            placeholder={
              masked !== "" ? S.settings.pluginSecretKeepHint : (field.placeholder ?? "")
            }
            autoComplete="off"
            onChange={(e) => onChange(e.target.value)}
          />,
        ),
        {
          // What is stored, as its mask, and the instruction to drop it on the next Save.
          status: shown && (
            <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-mono">{masked}</span>
              <span className="inline-flex items-center gap-2">
                <Checkbox
                  id={clearId}
                  checked={clearing}
                  disabled={disabled}
                  onCheckedChange={(on) => onClearingChange(on)}
                />
                <label htmlFor={clearId} className="text-foreground">
                  {S.settings.pluginSecretClear}
                </label>
              </span>
            </span>
          ),
        },
      );
    }
    case "number":
      return row(
        HashIcon,
        box(
          <Input
            {...a11y()}
            type="number"
            value={typed}
            placeholder={field.placeholder ?? ""}
            onChange={(e) => onChange(e.target.value)}
          />,
        ),
      );
    default:
      return row(
        TextCursorInputIcon,
        box(
          <Input
            {...a11y()}
            value={typed}
            placeholder={field.placeholder ?? ""}
            autoComplete="off"
            onChange={(e) => onChange(e.target.value)}
          />,
        ),
      );
  }
}
