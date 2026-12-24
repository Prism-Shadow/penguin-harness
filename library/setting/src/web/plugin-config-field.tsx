/**
 * One field of a settings group, drawn from its declared type as a row of the group's card: an
 * icon tile (the host's own fields by what they are, a plugin's by kind), its name, what it means and the shape its value takes under the name (the
 * owner's ruling of 2026-12-22 for the Settings route: a row's explanation is on screen, a
 * switch's too), and its control at the end — a text box, a password box with the stored value's
 * mask and a clear box under the name, a switch (held where one position is not supported here),
 * a number box, a select (its options this machine cannot honour greyed out with the reason). A
 * list of lines or a table (plugin-config-table.tsx) is a row naming it with the editor across
 * the card under it. It shows the draft it is handed and reports each edit; the page owns the
 * drafts, the errors and what a change sets in motion.
 */
import type {
  PluginConfigEntry,
  PluginConfigField,
} from "@prismshadow/penguin-library-plugin/types";
import { useId, type ReactNode } from "react";
import {
  Checkbox,
  InfoPopover,
  Input,
  PasswordInput,
  useKitStrings,
} from "@prismshadow/penguin-kit";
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
import { S, localizedText, type Locale } from "@prismshadow/penguin-web/internal";
import { ConfigTable } from "./plugin-config-table";
import { ConfigListEditor } from "./plugin-config-list-editor";
import { OptionSelect } from "./plugin-config-parts";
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
  errorLine?: number;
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
  // What the field means, then the shape a value must take, both under its name.
  const info = localized(field.description, field.descriptionZh);
  const hint = localized(field.hint, field.hintZh);
  const [first, rest] =
    info !== undefined && FIRST_SENTENCE.has(`${entry.name}.${name}`)
      ? firstSentence(info, locale)
      : [info, undefined];
  const explained = sentences(first, hint);
  const description = explained === "" ? undefined : explained;
  const id = useId();
  const clearId = useId();
  const invalid = error !== undefined;
  // The row's lines describe its control; the error is its error message too.
  const rowId = `${id}-row`;
  const described = rowDescribedBy(rowId, { description, error });
  const errorId = invalid ? `${rowId}-error` : undefined;
  /** What every typed control carries: its row's lines, and its error while there is one. */
  const a11y = {
    ...(described !== undefined ? { "aria-describedby": described } : {}),
    ...(errorId !== undefined ? { "aria-errormessage": errorId } : {}),
  };
  // The server falls back to a default before enforcing required. Toggles, closed choices
  // and table rows always hold a value, so only mark the controls that can be left blank.
  const optional = field.required !== true || field.default !== undefined;
  const anchor = fieldAnchor(entry.name, name);
  const own = FIELD_ICONS[`${entry.name}.${name}`];
  /** A typed field's row: its name, its line, the control at the end, an error under the name. */
  const row = (kind: RowIcon, control: ReactNode, markOptional = false, field = true) => (
    <SettingsRow
      key={name}
      rowId={rowId}
      anchor={anchor}
      icon={own ?? kind}
      label={<Named label={label} optional={markOptional} />}
      labelFor={id}
      description={description}
      error={error}
    >
      {field ? <div className="w-64 max-w-full @max-md:w-full">{control}</div> : control}
    </SettingsRow>
  );
  /** Over an editor as wide as the card, a list's or a table's text runs as wide too. */
  const OVER_EDITOR = "[&_[data-slot=item-description]]:text-pretty";
  /** A list's or a table's name. The card puts the focus on it when the line edited is gone. */
  const blockName = (markOptional: boolean) => (
    <span className="inline-flex items-center gap-1">
      <span data-plugin-field-name tabIndex={-1}>
        <Named label={label} optional={markOptional} />
      </span>
      {rest !== undefined && <InfoPopover subject={label}>{rest}</InfoPopover>}
    </span>
  );
  /** A list's or a table's row naming it, with its editor across the card under it. */
  const block = (kind: RowIcon, editor: ReactNode, markOptional = false) => (
    <div key={name} data-plugin-field={name}>
      <SettingsRow
        anchor={anchor}
        icon={own ?? kind}
        label={blockName(markOptional)}
        description={description}
        error={errorLine === undefined ? error : undefined}
        className={OVER_EDITOR}
      />
      <SettingsBlock className="pt-0">{editor}</SettingsBlock>
    </div>
  );
  switch (field.type) {
    case "table": {
      const table = (value as TableDraft | undefined) ?? {
        rows: {},
        added: {},
        order: [],
      };
      return (
        <div key={name} data-plugin-field={name}>
          <SettingsRow
            anchor={anchor}
            icon={own ?? TableIcon}
            label={blockName(false)}
            description={description}
            className={OVER_EDITOR}
          />
          <SettingsBlock className="overflow-x-auto pt-0">
            <ConfigTable
              bare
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
          </SettingsBlock>
        </div>
      );
    }
    case "enum":
      return row(
        ListChecksIcon,
        <OptionSelect
          id={id}
          variant="plain"
          aria-invalid={invalid}
          {...a11y}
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
        false,
        false,
      );
    case "list":
      return block(
        ListIcon,
        <ConfigListEditor
          bare
          field={field}
          value={value}
          error={error}
          {...(errorLine !== undefined ? { errorLine, errorId: `${rowId}-error` } : {})}
          disabled={disabled}
          locale={locale}
          optional={optional}
          onChange={onChange}
        />,
        optional,
      );
    case "boolean": {
      // A position this machine cannot honour ("true" / "false") is named under the switch as its
      // status, and the switch is held at the other one — unless it already stands there (a
      // backend went away since), where it stays movable so the setting can be put right. A
      // switch has no value to type, so a manifest's hint on it is explanation too.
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
      const masked = typeof entry.values[name] === "string" ? (entry.values[name] as string) : "";
      const typed = typeof value === "string" ? (value as string) : "";
      // The stored mask is the row's status, which describes the input too.
      const secretDescribed = rowDescribedBy(rowId, {
        description,
        status: masked !== "" && typed === "",
        error,
      });
      const secretA11y = {
        ...(secretDescribed !== undefined ? { "aria-describedby": secretDescribed } : {}),
        ...(errorId !== undefined ? { "aria-errormessage": errorId } : {}),
      };
      return (
        <SettingsRow
          key={name}
          rowId={rowId}
          anchor={anchor}
          icon={own ?? KeyRoundIcon}
          label={<Named label={label} optional={optional} />}
          labelFor={id}
          description={description}
          // What is stored, as its mask, and the instruction to drop it on the next Save.
          status={
            masked !== "" && typed === "" ? (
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
            ) : undefined
          }
          error={error}
        >
          <div className="w-64 max-w-full @max-md:w-full">
            <PasswordInput
              id={id}
              aria-invalid={invalid}
              {...secretA11y}
              value={typed}
              placeholder={
                masked !== "" ? S.settings.pluginSecretKeepHint : (field.placeholder ?? "")
              }
              disabled={disabled}
              autoComplete="off"
              onChange={(e) => onChange(e.target.value)}
            />
          </div>
        </SettingsRow>
      );
    }
    case "number":
      return row(
        HashIcon,
        <Input
          id={id}
          aria-invalid={invalid}
          {...a11y}
          type="number"
          value={typeof value === "string" ? (value as string) : ""}
          placeholder={field.placeholder ?? ""}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
        />,
        optional,
      );
    default:
      return row(
        TextCursorInputIcon,
        <Input
          id={id}
          aria-invalid={invalid}
          {...a11y}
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
