/**
 * One settings entry and the entries drawn inside it, with how they are stored.
 *
 * - Switches write their own value the moment they move, show the new position at once, and go back
 *   with a toast when the write is refused. They are no part of the draft.
 * - Everything typed waits for the entry's own Save, a table's switches included. It sends only the
 *   fields that changed, and nothing while a number does not parse. A refused field says so under
 *   itself and takes the focus; a Save that fails keeps the draft.
 * - When the page reads the entries again, what is typed stays, against the new values.
 *
 * plugin-group-page.tsx lays the group out.
 */
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import type {
  PluginConfigEntry,
  PluginConfigField,
} from "@prismshadow/penguin-library-plugin/types";
import { Button, toast, useFormDraft, useSaving } from "@prismshadow/penguin-kit";
import { PlayIcon } from "kubai-icons-react/line";
import * as api from "@prismshadow/penguin-web/internal";
import {
  ApiError,
  S,
  apiErrorText,
  dispatchPluginConfigSaved,
  toastApiError,
} from "@prismshadow/penguin-web/internal";
import { SETTINGS_SCOPE } from "./lib/unsaved/scopes";
import type { Locale } from "@prismshadow/penguin-web/internal";
import { AdvancedFold } from "./advanced-fold";
import {
  baselineOf,
  drawnFields,
  fieldAnchor,
  sameValue,
  switchedOff,
  typedDraftOf,
  valueOf,
  type Draft,
} from "./plugin-config-draft";
import { ConfigField } from "./plugin-config-field";
import { listLinesOf } from "./plugin-config-list-editor";
import { ConfigNotices } from "./plugin-config-heading";
import { pluginWords } from "./plugin-config-parts";
import { PluginGroupPage, type PluginGroupPageProps } from "./plugin-group-page";
import { SettingsCard, SettingsFormFooter, SettingsRow } from "./settings-kit";

/** A card's draft: each member entry's typed fields, and the secrets the next Save clears. */
export interface CardDraft {
  drafts: Record<string, Draft>;
  /** `<plugin>\0<field>` of every secret whose stored value the next Save drops. */
  clearing: string[];
}

const keyOf = (entry: string, field: string) => `${entry}\0${field}`;

/** Whether a `keyOf` key is one of the entry's. */
const isOf = (entry: string, key: string) => key.startsWith(`${entry}\0`);

const typedFields = (entry: PluginConfigEntry): Array<[string, PluginConfigField]> =>
  Object.entries(entry.configuration.properties).filter(([, field]) => field.type !== "boolean");

/** The draft the card's members start from: what is stored, every secret empty. */
export function cardDraftOf(members: readonly PluginConfigEntry[]): CardDraft {
  return {
    drafts: Object.fromEntries(members.map((e) => [e.name, typedDraftOf(e)])),
    clearing: [],
  };
}

/** A secret as typed: blank keeps what is stored. */
const typedSecret = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** What a Save of this draft would send, field by field: what dirtiness compares. */
function sentForm(members: readonly PluginConfigEntry[], draft: CardDraft): unknown {
  return {
    values: Object.fromEntries(
      members.map((entry) => [
        entry.name,
        Object.fromEntries(
          typedFields(entry).map(([name, field]) => {
            const typed = draft.drafts[entry.name]?.[name];
            return [name, field.type === "secret" ? typedSecret(typed) : valueOf(field, typed)];
          }),
        ),
      ]),
    ),
    clearing: [...draft.clearing].sort(),
  };
}

/** The number boxes of the draft that hold no finite number: Save sends nothing while there is one. */
export function unparsedNumbers(members: readonly PluginConfigEntry[], draft: CardDraft): string[] {
  return members.flatMap((entry) =>
    typedFields(entry)
      .filter(([name, field]) => {
        const v = valueOf(field, draft.drafts[entry.name]?.[name]);
        return field.type === "number" && typeof v === "number" && !Number.isFinite(v);
      })
      .map(([name]) => keyOf(entry.name, name)),
  );
}

/**
 * The update one entry's draft makes, or `null` when it changes nothing. Only what changed is
 * sent: an untouched field would store its default as a value, pinning it against a later
 * change of the default.
 */
function updateOf(entry: PluginConfigEntry, draft: CardDraft): Record<string, unknown> | null {
  const own = draft.drafts[entry.name] ?? {};
  const values: Record<string, unknown> = {};
  for (const [name, field] of typedFields(entry)) {
    if (field.type === "secret") {
      const typed = typedSecret(own[name]);
      if (typed !== "") values[name] = typed;
      else if (draft.clearing.includes(keyOf(entry.name, name))) values[name] = null;
      continue;
    }
    const v = valueOf(field, own[name]);
    if (!sameValue(v, baselineOf(field, entry.values[name]))) values[name] = v;
  }
  return Object.keys(values).length > 0 ? values : null;
}

/** The draft with the saved entries' parts reset to what they now store. */
function withSaved(draft: CardDraft, saved: readonly PluginConfigEntry[]): CardDraft {
  return {
    drafts: { ...draft.drafts, ...cardDraftOf(saved).drafts },
    clearing: draft.clearing.filter((k) => !saved.some((e) => isOf(e.name, k))),
  };
}

/** The line of a list that an edit changed: -1 when it took one away, undefined for no list. */
function editedLine(before: unknown, after: unknown): number | undefined {
  // A table: its rows are no lines to go back to.
  if (!Array.isArray(after)) return typeof after === "object" && after !== null ? -1 : undefined;
  const lines = listLinesOf(before);
  if (after.length < lines.length) return -1;
  return after.findIndex((line, i) => line !== lines[i]);
}

/** The line a refusal is about, -1 when it names none. An older server's message ends with it. */
function refusedLine(lines: readonly string[], e: ApiError): number {
  const value = e.details?.value;
  return lines.findIndex((line) => {
    const text = line.trim();
    return text !== "" && (value !== undefined ? text === value : e.message.endsWith(text));
  });
}

/** What a page that lays a group out by itself is given: the group's page, and a write of its own. */
export interface GroupLayout extends PluginGroupPageProps {
  /**
   * Stores `values` of the group at once, as a switch does, and puts them in the draft too, so a
   * form beside the control isn't left behind. Resolves with whether they were stored. `named` is
   * what was chosen, for a question about it; `onWrite` is called once it is being stored.
   */
  apply: (
    values: Record<string, unknown>,
    on?: { named?: string; onWrite?: () => void },
  ) => Promise<boolean>;
}

/**
 * Asked with every change before a card stores it, a switch, a Save or a page's own control alike:
 * false leaves it unstored. A page whose settings hold something back gives it to the cards inside.
 */
export type AskBeforeSave = (change: {
  entry: PluginConfigEntry;
  values: Record<string, unknown>;
  named?: string | undefined;
  /** Where it is stored: null for this server. */
  machine: string | null;
  /** The entry as the server has it now; null when it doesn't say. */
  read: () => Promise<PluginConfigEntry | null>;
}) => Promise<boolean>;
export const SaveGuard = createContext<AskBeforeSave | null>(null);

/** So long the server has to say what it holds, and so long until the wait is shown. */
const READ_MS = 5000;
const SHOWN_MS = 300;

export interface PluginCardProps {
  /** The card's own entry, then the entries drawn inside it. */
  members: readonly PluginConfigEntry[];
  /** The machine whose settings are on screen: null for this server. */
  machine: string | null;
  /** What on the page is mid-write (a card's save, a switch, an action); everything waits for it. */
  busy: string | null;
  /** Shared with the page: whoever marked it clears only its own mark. */
  setBusy: Dispatch<SetStateAction<string | null>>;
  locale: Locale;
  /** One entry's stored state changed: the page takes it as the new truth. */
  onStored: (entry: PluginConfigEntry) => void;
  /** The server answered with every entry: the page takes them all. */
  onStoredAll: (entries: PluginConfigEntry[]) => void;
  /** A group action's button: the page decides whether to ask before it runs. */
  onAction: (entry: PluginConfigEntry, action: string) => void;
  /** An entry's `switch` was turned on (and stored). */
  onSwitchedOn: (entry: PluginConfigEntry) => void;
  /** Lays the group out in place of its page (plugin-group-page.tsx). */
  layout?: ((group: GroupLayout) => ReactNode) | undefined;
  /** On a plugin's page holding more than one group: each is headed by its own title. */
  titled?: boolean;
  /** On a page: whether its options have a heading (plugin-group-page.tsx). */
  headed?: boolean;
}

export function PluginCard({
  layout,
  titled = false,
  headed = true,
  members,
  machine,
  busy,
  setBusy,
  locale,
  onStored,
  onStoredAll,
  onAction,
  onSwitchedOn,
}: PluginCardProps) {
  const card = members[0]!;
  const form = useFormDraft(cardDraftOf(members), {
    scope: SETTINGS_SCOPE,
    normalize: (draft) => sentForm(members, draft),
  });
  // A Save holds the dialog's close until it answers; a switch's write does not.
  useSaving(
    members.some((m) => busy === m.name),
    SETTINGS_SCOPE,
  );
  /**
   * What the server refused at the last save, by `<plugin>\0<field>` (a table's cells by
   * `.row.column`), and the line of a list that it named.
   */
  const [refused, setRefused] = useState<Record<string, { text: string; line?: number }>>({});
  /** Each entry's field that was edited last; `line` is a list's, -1 when that line is gone. */
  const edited = useRef<Record<string, { name: string; line?: number }>>({});
  /** Where the focus goes once the controls are live again after a save or a reset. */
  const focusAt = useRef<{ entry: string; name: string; line?: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const at = focusAt.current;
    const page = root.current;
    if (busy !== null || at === null || page === null) return;
    focusAt.current = null;
    // Save let the focus go as it was held or hidden; focus that is somewhere else by now stays there.
    const active = document.activeElement;
    if (active !== null && active !== document.body && !page.contains(active)) return;
    const row = page.querySelector(
      `[data-settings-anchor="${CSS.escape(fieldAnchor(at.entry, at.name))}"]`,
    );
    const controls = (row?.closest("[data-plugin-field]") ?? row)?.querySelectorAll<HTMLElement>(
      'input:not([type="hidden"], [aria-hidden="true"]), textarea, [role="combobox"]',
    );
    const name = row?.querySelector<HTMLElement>("[data-plugin-field-name]");
    (at.line === undefined ? controls?.[0] : (controls?.[at.line] ?? name))?.focus();
  });
  /** Switches mid-write, at the position they were flipped to. */
  const [flipping, setFlipping] = useState<Record<string, boolean>>({});

  const guard = useContext(SaveGuard);
  /** From the question about a change to the server's answer, nothing else is stored. */
  const storing = useRef(false);
  /** How many writes have begun: a reading that one overtook no longer speaks for the card. */
  const writes = useRef(0);
  const beginWrite = (key: string) => {
    writes.current += 1;
    setBusy(key);
  };
  const free = (key: string) => setBusy((now) => (now === key ? null : now));

  const unparsed = unparsedNumbers(members, form.draft);
  // Checked on Save, by entry; after the first press, as the boxes change. Reset clears it.
  const [submitted, setSubmitted] = useState<readonly string[]>([]);
  const errors: typeof refused = { ...refused };
  for (const key of unparsed) {
    if (submitted.some((name) => isOf(name, key)))
      errors[key] = { text: S.settings.pluginFieldNotNumber };
  }

  /** A boolean field as it stands: the position it is being flipped to, else the stored one. */
  const switchValue = (entry: PluginConfigEntry, name: string) =>
    flipping[keyOf(entry.name, name)] ?? entry.values[name] === true;

  /** An entry as drawn: its typed draft with its switches as they stand. */
  const viewOf = (entry: PluginConfigEntry): Draft => {
    const view: Draft = { ...(form.draft.drafts[entry.name] ?? {}) };
    for (const [name, field] of Object.entries(entry.configuration.properties)) {
      if (field.type === "boolean") view[name] = switchValue(entry, name);
    }
    return view;
  };

  /** Someone edited the field: the focus returns to it once Reset and Save are gone. */
  const noteEdit = (entry: string, name: string, line?: number) => {
    edited.current[entry] = { name, ...(line !== undefined ? { line } : {}) };
  };

  const patch = (entry: string, name: string, value: unknown) => {
    form.setDraft((prev) => ({
      ...prev,
      drafts: { ...prev.drafts, [entry]: { ...(prev.drafts[entry] ?? {}), [name]: value } },
    }));
    setRefused(({ [keyOf(entry, name)]: _said, ...rest }) => rest);
  };

  const setClearing = (key: string, on: boolean) =>
    form.setDraft((prev) => ({
      ...prev,
      clearing: on ? [...new Set([...prev.clearing, key])] : prev.clearing.filter((k) => k !== key),
    }));

  /** Reads the entry again and shows it, for what another window or a lost answer changed. */
  const readAgain = async (entry: PluginConfigEntry): Promise<PluginConfigEntry | null> => {
    const begun = writes.current;
    const overtaken = () => writes.current !== begun;
    const mark = keyOf(entry.name, "read");
    const shown = window.setTimeout(() => setBusy((now) => now ?? mark), SHOWN_MS);
    let late = 0;
    try {
      const res = await Promise.race([
        api.adminGetPluginConfig(machine),
        new Promise<null>((done) => (late = window.setTimeout(() => done(null), READ_MS))),
      ]);
      const now = res?.plugins.find((e) => e.name === entry.name) ?? null;
      if (now !== null && !overtaken() && !sameValue(now.values, entry.values)) {
        onStored(now);
        tell(entry);
      }
      return now;
    } catch {
      return null;
    } finally {
      clearTimeout(shown);
      clearTimeout(late);
      free(mark);
    }
  };

  /** Whether `values` may be stored: the page's guard is asked, where there is one. */
  const mayStore = async (
    entry: PluginConfigEntry,
    values: Record<string, unknown>,
    named?: string,
  ): Promise<boolean> =>
    guard === null || guard({ entry, values, named, machine, read: () => readAgain(entry) });

  /** Sends `values`; the answer is the new truth. Resolves with the entry as it is stored now. */
  const store = async (entry: PluginConfigEntry, values: Record<string, unknown>) => {
    const res = await api.adminPutPluginConfig({ name: entry.name, values }, machine);
    const stored = res.plugins.find((e) => e.name === entry.name);
    if (stored !== undefined) onStored(stored);
    else onStoredAll(res.plugins);
    return stored;
  };
  /** Pages showing what the card configures (the composer's permission menu) read it again. */
  const tell = (entry: PluginConfigEntry) =>
    dispatchPluginConfigSaved({ group: entry.name, card: card.name });

  /** Writes `values` to their entry now. Whether it was stored. */
  const write = async (
    entry: PluginConfigEntry,
    key: string,
    values: Record<string, unknown>,
    on: { named?: string; onWrite?: () => void } = {},
  ): Promise<boolean> => {
    if (storing.current) return false;
    storing.current = true;
    try {
      if (!(await mayStore(entry, values, on.named))) return false;
      beginWrite(key);
      on.onWrite?.();
      const stored = await store(entry, values);
      tell(entry);
      const name = entry.configuration.switch;
      if (name !== undefined && values[name] === true) onSwitchedOn(stored ?? entry);
      return true;
    } catch (e) {
      toastApiError(e);
      // It may have been stored all the same, and only the answer lost.
      if (guard !== null) void readAgain(entry);
      return false;
    } finally {
      storing.current = false;
      free(key);
    }
  };

  /** A switch: its own value, to its own entry, now. */
  const flip = async (entry: PluginConfigEntry, name: string, next: boolean) => {
    if (busy !== null) return;
    const key = keyOf(entry.name, name);
    await write(
      entry,
      key,
      { [name]: next },
      { onWrite: () => setFlipping((prev) => ({ ...prev, [key]: next })) },
    );
    setFlipping(({ [key]: _done, ...rest }) => rest);
  };

  /** `GroupLayout.apply`: the card's own entry, now. */
  const apply: GroupLayout["apply"] = async (values, on) => {
    if (busy !== null) return false;
    const stored = await write(card, keyOf(card.name, "apply"), values, on);
    if (stored) {
      for (const [name, field] of typedFields(card)) {
        if (name in values && field.type !== "secret") patch(card.name, name, values[name]);
      }
    }
    return stored;
  };

  /** Whether something typed in the entry's own fields is unsaved. */
  const changed = (entry: PluginConfigEntry) => updateOf(entry, form.draft) !== null;

  /** Forgets what was said about the entry's fields. */
  const clearErrors = (entry: PluginConfigEntry) =>
    setRefused((prev) =>
      Object.fromEntries(Object.entries(prev).filter(([key]) => !isOf(entry.name, key))),
    );

  /** Saves what is typed in one entry; what is typed in the card's others stays as it is. */
  const save = async (entry: PluginConfigEntry) => {
    const draft = form.draft;
    const values = updateOf(entry, draft);
    if (busy !== null || values === null) return;
    setSubmitted((prev) => [...new Set([...prev, entry.name])]);
    if (unparsed.some((key) => isOf(entry.name, key))) return;
    if (storing.current) return;
    storing.current = true;
    try {
      if (!(await mayStore(entry, values))) return;
      beginWrite(entry.name);
      clearErrors(entry);
      const stored = await store(entry, values);
      const saved = stored === undefined ? [] : [stored];
      // The draft is clean as a whole only when this was all of it.
      if (members.some((other) => other !== entry && changed(other))) {
        form.setDraft((prev) => withSaved(prev, saved));
      } else form.adopt(withSaved(draft, saved));
      focusEdited(entry);
      toast.success(S.common.saved);
      tell(entry);
    } catch (e) {
      // The refusal names its field, and it renders under that field. A machine's older server names
      // it only in the message, as `"field" …`.
      const named =
        e instanceof ApiError
          ? (e.details?.field ??
            (e.code === "plugin_config_invalid" ? /^"([^"]+)"/.exec(e.message)?.[1] : undefined))
          : undefined;
      if (named !== undefined) {
        const found = refusedLine(listLinesOf(draft.drafts[entry.name]?.[named]), e as ApiError);
        const line = found >= 0 ? { line: found } : {};
        setRefused((prev) => ({
          ...prev,
          [keyOf(entry.name, named)]: { text: apiErrorText(e), ...line },
        }));
        focusAt.current = { entry: entry.name, name: named.split(".")[0]!, ...line };
      } else {
        toastApiError(e);
        // A named field is a no: nothing was stored. Anything else may have been, all the same.
        if (guard !== null) void readAgain(entry);
      }
    } finally {
      storing.current = false;
      free(entry.name);
    }
  };

  /** Reset and Save are about to go: the focus returns to what they were for. */
  const focusEdited = (entry: PluginConfigEntry) => {
    const last = edited.current[entry.name];
    if (last !== undefined) focusAt.current = { entry: entry.name, ...last };
  };

  /** Puts back what is stored in one entry. */
  const reset = (entry: PluginConfigEntry) => {
    focusEdited(entry);
    form.setDraft((prev) => withSaved(prev, [entry]));
    clearErrors(entry);
    setSubmitted((prev) => prev.filter((name) => name !== entry.name));
  };

  /**
   * An entry's Reset and Save, the foot of its card: open only while something typed in it is
   * unsaved (or its save is in flight). None where there is nothing to type (switches only, or a
   * status alone).
   */
  const footerOf = (entry: PluginConfigEntry) =>
    typedFields(entry).length === 0 ? null : (
      <SettingsFormFooter
        dirty={changed(entry)}
        busy={busy === entry.name}
        onReset={() => reset(entry)}
        onSave={() => void save(entry)}
        saveLabel={busy === entry.name ? S.common.saving : S.common.save}
        resetLabel={S.common.reset}
      />
    );

  const control = (entry: PluginConfigEntry, name: string, field: PluginConfigField) => {
    const key = keyOf(entry.name, name);
    const own = form.draft.drafts[entry.name];
    const choiceField = field.rowChoice?.field;
    const isSwitch = field.type === "boolean";
    return (
      <ConfigField
        key={name}
        entry={entry}
        name={name}
        field={field}
        value={isSwitch ? switchValue(entry, name) : own?.[name]}
        error={errors[key]?.text}
        errorLine={errors[key]?.line}
        // A refused cell is named `<field>.<row>.<column>`; the table lists them under itself.
        tableErrors={Object.entries(errors)
          .filter(([k]) => k === key || k.startsWith(`${key}.`))
          .map(([, { text }]) => text)}
        choice={choiceField !== undefined ? own?.[choiceField] : undefined}
        onChoice={(row) => {
          if (choiceField === undefined) return;
          noteEdit(entry.name, name, -1);
          patch(entry.name, choiceField, row);
        }}
        clearing={form.draft.clearing.includes(key)}
        onChange={(value) => {
          if (isSwitch) {
            void flip(entry, name, value === true);
            return;
          }
          noteEdit(entry.name, name, editedLine(own?.[name], value));
          patch(entry.name, name, value);
          // Typing a new secret is not also clearing it.
          if (field.type === "secret") setClearing(key, false);
        }}
        onClearingChange={(on) => {
          noteEdit(entry.name, name);
          setClearing(key, on);
        }}
        disabled={busy !== null}
        locale={locale}
      />
    );
  };

  /** An entry drawn inside the group (the plugin index's sources): a card of its own. */
  const nestedCard = (child: PluginConfigEntry) => {
    const say = pluginWords(locale);
    const { title, titleZh, description, descriptionZh } = child.configuration;
    const all = drawnFields(child, viewOf(child)).map(([name, field]) => ({
      advanced: field.advanced === true,
      row: control(child, name, field),
    }));
    const advanced = all.filter((field) => field.advanced);
    // With no title it is its fields alone.
    const live = title !== undefined && !switchedOff(child, viewOf(child));
    return (
      <div key={child.name} data-plugin-config={child.name} className="flex flex-col gap-4">
        <SettingsCard
          title={say(title, titleZh)}
          description={title === undefined ? undefined : say(description, descriptionZh)}
          footer={footerOf(child)}
        >
          {all.filter((field) => !field.advanced).map(({ row }) => row)}
          {live &&
            (child.actions ?? []).map((action) => (
              <SettingsRow
                key={action.id}
                icon={PlayIcon}
                label={say(action.title, action.titleZh)}
                description={say(action.description, action.descriptionZh)}
              >
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy !== null}
                  onClick={() => onAction(child, action.id)}
                >
                  {say(action.title, action.titleZh)}
                </Button>
              </SettingsRow>
            ))}
        </SettingsCard>
        {live && (child.notices ?? []).length > 0 && (
          <ConfigNotices entry={child} title={say(title, titleZh)} locale={locale} />
        )}
        {advanced.length > 0 && (
          <AdvancedFold>
            <SettingsCard>{advanced.map(({ row }) => row)}</SettingsCard>
          </AdvancedFold>
        )}
      </div>
    );
  };

  // Switched off, the group keeps what waits for its Save: that is where the Save is.
  const live = !switchedOff(card, viewOf(card));
  const children = members
    .slice(1)
    .filter((child) => live || changed(child) || busy === child.name);
  const page: PluginGroupPageProps = {
    ref: root,
    entry: card,
    live,
    titled,
    headed,
    drawn: drawnFields(card, viewOf(card)),
    control: (name, field) => control(card, name, field),
    disabled: busy !== null,
    onAction: (action) => onAction(card, action),
    locale,
    nested: children.length > 0 ? children.map(nestedCard) : null,
    footer: footerOf(card),
  };
  return layout === undefined ? <PluginGroupPage {...page} /> : layout({ ...page, apply });
}
