/**
 * What an app says of the window's top row. In the app's window the title and the buttons of every
 * page stand on that row. An app's page is a document of its own, so it says what belongs there, and
 * the row draws it (lib/frame-title-row.tsx). An app takes part by saying so in its manifest
 * (`renderer.iframe.titleRow`); every other page keeps its header and says nothing.
 *
 * - `{ type: "penguin:title-row", row }`, from the frame: the whole row, anew each time anything on
 *   it changes; `row: null` takes it back. Nothing is added to what was said before.
 * - `{ type: "penguin:title-row-press", id, value? }`, to the frame: the button, the way back or the
 *   menu entry with that `id` was pressed; with `value`, that one of its choices was taken.
 *
 * While the row shows what the page said, the page's root carries `data-title-row`: the page's own
 * style sheet puts its header away by it, and has it back in a dock, on a phone and in a tab.
 */
export const TITLE_ROW_MESSAGE = "penguin:title-row";
export const TITLE_ROW_PRESS_MESSAGE = "penguin:title-row-press";
export const TITLE_ROW_ATTR = "data-title-row";

/** The drawings a button may have, by their names. */
export const TITLE_ROW_ICONS = ["panel", "play"] as const;

interface Pressable {
  id: string;
  label: string;
  disabled: boolean;
}

export interface TitleRowEntry extends Pressable {
  /** The keys that do the same in the page. */
  shortcut?: string;
  /** An entry that opens a menu beside it. */
  menu?: Pressable[];
}

export interface TitleRowButton extends Pressable {
  icon?: (typeof TITLE_ROW_ICONS)[number];
  /** The page's one main action. */
  primary: boolean;
  /** For a button that stays pressed. */
  pressed?: boolean;
  /** What a press does, where the label alone does not say it: "Hide history". */
  hint?: string;
  /** A button that opens a menu: its entries, in groups. */
  menu?: TitleRowEntry[][];
  /** A list to choose from in place of a button; `value` is the choice that holds. */
  choices?: { value: string; label: string }[];
  value?: string;
}

export interface TitleRow {
  title: string;
  /** A few words beside the title, such as "Saved". */
  status: string;
  back: Pressable | null;
  buttons: TitleRowButton[];
  /** A dialog of the page's is open: nothing on the row can be pressed. */
  disabled: boolean;
}

type Said = Record<string, unknown>;
const isSaid = (value: unknown): value is Said => typeof value === "object" && value !== null;
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const words = (value: unknown): string =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, 300) : "";

/** One thing to press, or nothing where it has no id, no words, or an id that is there already. */
function pressable(value: unknown, ids: Set<string>): (Pressable & { said: Said }) | null {
  if (!isSaid(value)) return null;
  const [id, label] = [words(value["id"]), words(value["label"])];
  if (id === "" || label === "" || ids.has(id)) return null;
  ids.add(id);
  return { id, label, disabled: value["disabled"] === true, said: value };
}

function entryOf(value: unknown, ids: Set<string>): TitleRowEntry[] {
  const found = pressable(value, ids);
  if (found === null) return [];
  const { said, ...entry } = found;
  const shortcut = words(said["shortcut"]);
  if (!Array.isArray(said["menu"])) return [{ ...entry, ...(shortcut === "" ? {} : { shortcut }) }];
  const menu = said["menu"].flatMap((one) => {
    const inIt = pressable(one, ids);
    return inIt === null ? [] : [{ id: inIt.id, label: inIt.label, disabled: inIt.disabled }];
  });
  return menu.length > 0 ? [{ ...entry, menu }] : [];
}

function buttonOf(value: unknown, ids: Set<string>): TitleRowButton[] {
  const found = pressable(value, ids);
  if (found === null) return [];
  const { said, ...button } = found;
  const hint = words(said["hint"]);
  const icon = TITLE_ROW_ICONS.find((name) => name === said["icon"]);
  const menu = listOf(said["menu"])
    .map((group) => listOf(group).flatMap((entry) => entryOf(entry, ids)))
    .filter((group) => group.length > 0);
  const choices = listOf(said["choices"]).flatMap((choice) =>
    isSaid(choice) && typeof choice["value"] === "string"
      ? [{ value: choice["value"], label: words(choice["label"]) }]
      : [],
  );
  return [
    {
      ...button,
      primary: said["primary"] === true,
      ...(icon === undefined ? {} : { icon }),
      ...(typeof said["pressed"] === "boolean" ? { pressed: said["pressed"] } : {}),
      ...(hint === "" ? {} : { hint }),
      ...(menu.length > 0 ? { menu } : {}),
      ...(Array.isArray(said["choices"])
        ? { choices, value: typeof said["value"] === "string" ? said["value"] : "" }
        : {}),
    },
  ];
}

/**
 * The row a page said, or null when it takes the row back or says nothing one could show. What is
 * wrong in a part leaves that part out.
 */
export function titleRowOf(value: unknown): TitleRow | null {
  if (!isSaid(value)) return null;
  const title = words(value["title"]);
  if (title === "") return null;
  const ids = new Set<string>();
  const back = pressable(value["back"], ids);
  return {
    title,
    status: words(value["status"]),
    back: back && { id: back.id, label: back.label, disabled: back.disabled },
    buttons: listOf(value["buttons"]).flatMap((button) => buttonOf(button, ids)),
    disabled: value["disabled"] === true,
  };
}
