/**
 * What an Agent is told of a page it has just written: the parts it made by hand where the
 * component kit has one, each with the place, the part to write instead and that part's page in the
 * Agent's guide. Ten at most, the worst first; nothing for a page that has none. It says what to
 * mend and stops nothing: a page that runs goes on running.
 */
import { kitUse, type Hand, type HandKind, type LibraryParts } from "./kit-use.js";
import type { ScanFile } from "./types.js";

/** The kinds that name the part to write instead, the worst first. The others are for a person. */
const TOLD: readonly HandKind[] = ["raw-control", "role", "before", "box"];
const MOST = 10;
/** Places named before the rest is only counted. */
const PLACES = 3;

function grouped<T>(all: readonly T[], keyOf: (one: T) => string): Map<string, T[]> {
  const by = new Map<string, T[]>();
  for (const one of all) by.set(keyOf(one), [...(by.get(keyOf(one)) ?? []), one]);
  return by;
}

const imports = (text: string, from: string) =>
  new RegExp(`\\bfrom\\s*["']${from}(/[^"']*)?["']`).test(text);

/** The files drawn with the kit: a page of the library before keeps it, and hears nothing. */
export function ofKit(files: readonly ScanFile[], library: LibraryParts): readonly ScanFile[] {
  if (!files.some((file) => imports(file.text, library.from))) return [];
  return files.filter(
    ({ path, text }) =>
      /\.[jt]sx$/.test(path) &&
      (library.before === undefined ||
        !imports(text, library.before) ||
        imports(text, library.from)),
  );
}

/** Parts that are described on another part's page. */
const ON: Readonly<Record<string, string>> = {
  FileUploadOverlay: "FileUpload",
  ItemGroup: "Item",
  ItemMedia: "Item",
  StatusDot: "Status",
};

/** `ToggleGroup` is described in `kit/toggle-group.md` of the Agent's guide. */
export const guideOf = (part: string) =>
  `kit/${(ON[part] ?? part).replace(/(?<=[a-z])(?=[A-Z])/g, "-").toLowerCase()}.md`;

/** One line for the same thing made by hand several times. */
function line(hands: readonly Hand[], from: string): string {
  const { kind, found, beside } = hands[0]!;
  // "<Tabs>, or <SidebarMenuButton isActive> in a side list": the first is the one meant.
  const [first = ""] = /[A-Z]\w*/.exec(beside!) ?? [];
  // A part alone may come without its brackets.
  const parts = beside!.includes("<") ? beside!.replace(/<([^>]+)>/g, "`$1`") : `\`${beside!}\``;
  const byFile = grouped(hands.slice(0, PLACES), (hand) => hand.path);
  const places = [...byFile].map(([path, on]) => `${path}:${on.map((h) => h.line).join(",")}`);
  const more = hands.length > PLACES ? ` and ${hands.length - PLACES} more` : "";
  const what = kind === "before" ? "parts of the library of before" : `${found} made by hand`;
  const write =
    kind === "box"
      ? `The kit has parts for this, for example \`${first}\``
      : `Write what ${from} has: ${parts}`;
  const guide = kind === "before" ? "each has its page in kit/" : guideOf(first);
  return `${places.join(", ")}${more}: ${what}. ${write} (${guide}). [hand-${kind}]`;
}

/** What people meet on every page comes first: fields, selects, buttons. Then dialogs, tabs, the rest. */
const PLAIN = new Set(["<input>", "<select>", "<textarea>", "<button>"]);
const rank = ({ kind, found, beside }: Hand) =>
  TOLD.indexOf(kind) * 2 +
  (PLAIN.has(found) && /^<\w+>$/.test(beside!) && beside !== "<Item>" ? 0 : 1);

export function pageHints(files: readonly ScanFile[], library: LibraryParts): string[] {
  const pages = ofKit(files, library);
  if (pages.length === 0) return [];
  const all = kitUse(pages, library, "product").hands.filter(
    (hand) => hand.reason === undefined && hand.beside !== undefined && TOLD.includes(hand.kind),
  );
  // A button made by hand is a box by its look too: it is told once, with the part that replaces it.
  const place = (hand: Hand) => `${hand.path}:${hand.line}`;
  const controls = new Set(all.filter((hand) => hand.kind !== "box").map(place));
  const hands = all.filter((hand) => hand.kind !== "box" || !controls.has(place(hand)));
  const same = grouped(hands, (h) => `${h.kind} ${h.kind === "box" ? "" : h.found} ${h.beside}`);
  const worst = [...same.values()].sort((a, b) => rank(a[0]!) - rank(b[0]!) || b.length - a.length);
  if (worst.length === 0) return [];
  const told = worst.slice(0, MOST).map((group, i) => `${i + 1}. ${line(group, library.from)}`);
  const left = worst.length - told.length;
  return [
    ...told,
    `${left > 0 ? `${left} more kinds are left out. ` : ""}Right as it is? Say why on the line above: {/* ui-allow hand-<kind>: <reason> */}`,
  ];
}
