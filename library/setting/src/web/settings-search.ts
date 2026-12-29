/**
 * Settings search: one row per setting, found in either language by its name, by its synonyms, by
 * the pinyin initials of its Chinese name ("zt" finds 主题), and by a query that says what to do with
 * it ("修改密码"; settings-search-words.ts reads those). A result is a place: the page, a sub-page and
 * the row's anchor, or a screen outside Settings. A row this viewer may not open is never matched.
 */
import {
  S,
  isSettingsPage,
  newPlace,
  oldPageOpen,
  settingsPath,
  type SettingsPlace,
  en,
  zh,
  pinyinInitial,
} from "@prismshadow/penguin-web/internal";
import {
  aboutOf,
  fold,
  isAbout,
  looselyAbout,
  mistyped,
  phraseHolds,
  phraseOf,
  vocabularyOf,
  type Phrase,
  type Vocabulary,
} from "./settings-search-words";
import { oldTitle, pageTitle } from "./page-title";
import {
  SEARCH_ROWS,
  type Named,
  type SearchContext,
  type SearchRow,
} from "./settings-search-rows";

export { SEARCH_ROWS, type Named, type SearchContext, type SearchRow };

/** The initials of a Chinese name's Han characters: "公司模式" → "gsms". */
export function pinyinInitials(text: string): string {
  return [...text]
    .filter((ch) => /[一-鿿]/.test(ch))
    .map(pinyinInitial)
    .join("");
}

export interface SearchResult {
  row: SearchRow;
  /** The row's name in the interface's language. */
  label: string;
  /** Its category's name, or "opens its own page" for a screen outside Settings; a category has none. */
  where?: string;
  /** The address choosing it opens. */
  to: string;
}

/** The row's name in both languages. */
function namesOf(row: SearchRow): Named {
  return typeof row.label === "function" ? { en: row.label(en), zh: row.label(zh) } : row.label;
}

/** The titles of the page a row is on, and of the one it was on, in both languages. */
function pageNames(row: SearchRow, isAdmin: boolean): string[] {
  const place = placeOf(row);
  const now = "outside" in place ? [] : [zh, en].map((d) => pageTitle(d, place.category, isAdmin));
  const before = [zh, en].map((d) => oldTitle(d, row.category)).filter((t) => t !== null);
  return [...now, ...before];
}

const vocabularies = { admin: new WeakMap(), member: new WeakMap() } as Record<
  "admin" | "member",
  WeakMap<SearchRow, Vocabulary>
>;
/** The row's words in both languages, and those of the page it is on, as this viewer has it. */
function wordsOf(row: SearchRow, isAdmin: boolean): Vocabulary {
  const known = vocabularies[isAdmin ? "admin" : "member"];
  let words = known.get(row);
  if (words === undefined) {
    const { zh: name, en: english } = namesOf(row);
    const pages = pageNames(row, isAdmin);
    const place = row.within ? [row.within.zh, row.within.en, ...pages] : pages;
    words = vocabularyOf(
      [name, english, ...(row.also ?? [])],
      row.outside === undefined ? place : [],
    );
    known.set(row, words);
  }
  return words;
}

/** How well `query`, as it is written, names a row; 0 for not at all. */
function scoreOf(row: SearchRow, query: string, isAdmin: boolean): number {
  const [name, english, ...also] = wordsOf(row, isAdmin).phrases;
  const names = [name!, english!];
  const whole = (phrase: Phrase) => phrase.join("");
  const holds = (phrase: Phrase) => phraseHolds(phrase, query);
  if (names.some((n) => whole(n) === query)) return 100;
  if (also.some((w) => whole(w) === query)) return 90;
  if (names.some((n) => whole(n).startsWith(query))) return 80;
  if (names.some(holds)) return 60;
  if (also.some(holds)) return 40;
  if (/^[a-z]+$/.test(query) && pinyinInitials(namesOf(row).zh).startsWith(query)) return 30;
  // The page it is on: a plugin's settings by the plugin's name, a category's by the category's.
  if (row.within !== undefined) {
    return [row.within.zh, row.within.en].map(phraseOf).some(holds) ? 20 : 0;
  }
  if (row.outside === undefined && pageNames(row, isAdmin).map(phraseOf).some(holds)) return 10;
  return 0;
}

/** The ways to read a query, the plainest first (settings-search-words.ts). */
function readingsOf(query: string, isAdmin: boolean): readonly ((row: SearchRow) => number)[] {
  const about = aboutOf(query);
  const joined = about.join("");
  return [
    (row) => scoreOf(row, fold(query), isAdmin),
    (row) =>
      joined === ""
        ? 0
        : scoreOf(row, joined, isAdmin) || (isAbout(wordsOf(row, isAdmin), about) ? 5 : 0),
    (row) => looselyAbout(wordsOf(row, isAdmin), about),
    (row) => (mistyped(wordsOf(row, isAdmin), about, pinyinInitials) ? 1 : 0),
  ];
}

/**
 * The rows `query` names that this viewer may open, best first (a row's order in the index breaks
 * ties, so a category's rows stay together). An empty query names none.
 */
export function searchSettings(
  query: string,
  context: SearchContext,
  rows: readonly SearchRow[] = SEARCH_ROWS,
  /** Where a screen outside Settings is opened from: the page Settings was opened on. */
  returnPath = "/",
): SearchResult[] {
  if (fold(query) === "") return [];
  const lang = S === en ? "en" : "zh";
  const open = rows.filter((row) => opens(row, context) && (row.when?.(context) ?? true));
  let found: { row: SearchRow; index: number; score: number }[] = [];
  for (const score of readingsOf(query, context.viewer.isAdmin)) {
    found = open
      .map((row, index) => ({ row, index, score: score(row) }))
      .filter((hit) => hit.score > 0);
    if (found.length > 0) break;
  }
  return withoutOldNames(found)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ row }) => {
      const label = namesOf(row)[lang];
      const where = whereOf(row, lang, context.viewer.isAdmin);
      return { row, label, to: addressOf(row, returnPath), ...(where === label ? {} : { where }) };
    });
}

/**
 * An old page's name is for who still looks for it: where the page that has its settings now is
 * found too, that one says it all, and so does a setting of the same name on that page.
 */
function withoutOldNames<T extends { row: SearchRow }>(found: T[]): T[] {
  const pages = new Set(
    found
      .filter(({ row }) => isPageRow(row) && isSettingsPage(row.category))
      .map((hit) => hit.row.category),
  );
  const nameOnPage = (row: SearchRow) => {
    const place = placeOf(row);
    return "outside" in place ? null : `${place.category} ${namesOf(row).zh}`;
  };
  const settings = new Set(
    found.filter(({ row }) => !isPageRow(row)).map(({ row }) => nameOnPage(row)),
  );
  return found.filter(({ row }) => {
    if (!isPageRow(row) || isSettingsPage(row.category)) return true;
    const place = placeOf(row);
    return "outside" in place || (!pages.has(place.category) && !settings.has(nameOnPage(row)));
  });
}

/** Whether a row is a page of Settings itself, by its present or its old name. */
const isPageRow = (row: SearchRow): boolean => row.id.startsWith("category-");

/** The icon of the page a row is on, by its registry name (settings-kit.tsx). */
export function iconOf(row: SearchRow): string {
  if (row.outside !== undefined) return "appWindow";
  const place = placeOf(row);
  return row.icon ?? ("outside" in place ? row.category : place.category);
}

/** Whether this viewer has the page a row is on. */
function opens(row: SearchRow, { viewer, categories }: SearchContext): boolean {
  if (row.outside !== undefined) return true;
  if (!oldPageOpen(row.category, viewer)) return false;
  const place = placeOf(row);
  // A plugin's own page is in no list of pages: whoever its row is for may open it.
  return (
    "outside" in place ||
    place.category === "plugins" ||
    categories.some((page) => page === place.category)
  );
}

/** Where the row is, as the result's second line says it. */
function whereOf(row: SearchRow, lang: keyof Named, isAdmin: boolean): string {
  const place = placeOf(row);
  if (row.outside !== undefined || "outside" in place) return S.settingsPage.opensElsewhere;
  const category = pageTitle(S, place.category, isAdmin);
  // A plugin's setting that stands on a page of the app is on no page named after the plugin.
  return row.within === undefined || place.sub === undefined
    ? category
    : `${category} › ${row.within[lang]}`;
}

function addressOf(row: SearchRow, returnPath: string): string {
  if (row.outside !== undefined) {
    return row.outside.startsWith("?")
      ? `${returnPath.split(/[?#]/)[0]}${row.outside}`
      : row.outside;
  }
  return settingsPath(targetOf(row));
}

/** The row's address as it is written in the index. */
function targetOf(row: SearchRow) {
  const anchor = row.anchor === undefined && row.sub === undefined ? row.id : row.anchor;
  return {
    category: row.category,
    ...(row.sub !== undefined ? { sub: row.sub } : {}),
    ...(typeof anchor === "string" ? { anchor } : {}),
  };
}

/** Where the row is now. */
function placeOf(row: SearchRow): SettingsPlace {
  return newPlace(targetOf(row));
}
