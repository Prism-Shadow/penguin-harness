/**
 * Ranks tools by the words of a query: BM25 over a tool's name, title, server, description and
 * the names and descriptions of its parameters. Pure.
 */

/** A tool as the ranking reads it. */
export interface SearchableTool {
  server: string;
  name: string;
  title?: string;
  description?: string;
  inputSchema: Record<string, unknown>;
}

const K1 = 1.2;
const B = 0.75;
/**
 * What a query word counts for when it occurs in a name. The text gives a word at most K1 + 1 =
 * 2.2 however often it repeats it, so a name wins over any number of mentions.
 */
const NAME_WEIGHT = 3;
const TITLE_WEIGHT = 1.5;
/** Every tool of a server shares this one: it points to the server, not to the tool in it. */
const SERVER_WEIGHT = 0.5;

/** How deep the parameters of parameters are read. */
const SCHEMA_DEPTH = 4;

const STOP_WORDS = new Set(
  "a an and are as at be by can do for from how i in into is it me my of on or our please that the their them this to tool tools use using want we what which with you your".split(
    " ",
  ),
);

/** The `limit` best matches, best first; tools without any word of the query are no matches. */
export function rankTools<T extends SearchableTool>(
  query: string,
  tools: readonly T[],
  limit: number,
): T[] {
  const words = new Set(wordsOf(query));
  const exact = spelling(query);
  const docs = tools.map(index);
  const average = docs.reduce((sum, doc) => sum + doc.length, 0) / docs.length || 1;
  const weights = [...words].map((word) => {
    const found = docs.filter((doc) => FIELDS.some((field) => doc[field].has(word))).length;
    return { word, idf: Math.log(1 + (docs.length - found + 0.5) / (found + 0.5)) };
  });
  return docs
    .map((doc) => {
      // Naming a tool finds that tool, whatever else mentions the words.
      if (exact !== "" && (exact === spelling(doc.tool.name) || exact === spelling(fullName(doc))))
        return { doc, score: Number.MAX_VALUE };
      let score = 0;
      for (const { word, idf } of weights) {
        const count = doc.text.get(word) ?? 0;
        const mentions = (count * (K1 + 1)) / (count + K1 * (1 - B + (B * doc.length) / average));
        score +=
          idf *
          ((doc.name.has(word) ? NAME_WEIGHT : 0) +
            (doc.title.has(word) ? TITLE_WEIGHT : 0) +
            (doc.server.has(word) ? SERVER_WEIGHT : 0) +
            mentions);
      }
      return { doc, score };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ doc }) => doc.tool);
}

/** Up to `limit` names spelled much like `name`, the closest first: what a wrong name may have meant. */
export function nearNames(name: string, names: readonly string[], limit = 3): string[] {
  const wanted = pairs(name);
  return names
    .map((candidate) => ({ candidate, score: similarity(wanted, pairs(candidate)) }))
    .filter(({ score }) => score >= 0.4)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ candidate }) => candidate);
}

interface Indexed<T> {
  tool: T;
  name: ReadonlySet<string>;
  title: ReadonlySet<string>;
  server: ReadonlySet<string>;
  /** Word → how often the description and the parameters have it. */
  text: ReadonlyMap<string, number>;
  length: number;
}
const FIELDS = ["name", "title", "server", "text"] as const;

function index<T extends SearchableTool>(tool: T): Indexed<T> {
  const about = [tool.description ?? "", ...parameterText(tool.inputSchema)].join("\n");
  const text = new Map<string, number>();
  for (const word of findable(about)) text.set(word, (text.get(word) ?? 0) + 1);
  return {
    tool,
    name: new Set(findable(tool.name)),
    title: new Set(findable(tool.title ?? "")),
    server: new Set(findable(tool.server)),
    text,
    length: wordsOf(about).length,
  };
}

function* parameterText(schema: unknown, depth = 0): Generator<string> {
  if (schema === null || typeof schema !== "object" || depth > SCHEMA_DEPTH) return;
  const { properties, items, anyOf, oneOf, allOf, description } = schema as Record<string, unknown>;
  if (depth > 0 && typeof description === "string") yield description;
  if (properties !== null && typeof properties === "object") {
    for (const [name, value] of Object.entries(properties)) {
      yield name;
      yield* parameterText(value, depth + 1);
    }
  }
  yield* parameterText(items, depth + 1);
  for (const branches of [anyOf, oneOf, allOf]) {
    if (Array.isArray(branches)) for (const b of branches) yield* parameterText(b, depth + 1);
  }
}

/** What a text is found by: its words, and each single Chinese character for a query of just one. */
function findable(text: string): string[] {
  return [...wordsOf(text), ...(text.match(CJK_CHAR) ?? [])];
}

/**
 * The words of a text, lower case and without their endings: `listPullRequests` and
 * `list_pull_requests` both give list, pull, request, and `VMs` gives vm. Chinese, Japanese and Korean, written
 * without spaces, give every pair of neighbouring characters.
 */
export function wordsOf(text: string): string[] {
  const spaced = text
    // The plural of an acronym, whose small letter would else begin a word.
    .replace(/(\p{Lu}{2,})s(?!\p{Ll})/gu, "$1")
    .replace(/([\p{Ll}\d])(\p{Lu})/gu, "$1 $2")
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, "$1 $2")
    .toLowerCase();
  const words: string[] = [];
  for (const [run] of spaced.matchAll(CJK_OR_WORD)) {
    if (!CJK.test(run)) {
      if (!STOP_WORDS.has(run)) words.push(stem(run));
      continue;
    }
    const chars = [...run];
    if (chars.length === 1) words.push(run);
    for (let i = 1; i < chars.length; i += 1) words.push(chars[i - 1]! + chars[i]!);
  }
  return words;
}
const CJK_CHARS = "\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}";
const CJK = new RegExp(`[${CJK_CHARS}]`, "u");
const CJK_CHAR = new RegExp(CJK, "gu");
const CJK_OR_WORD = new RegExp(`[${CJK_CHARS}]+|(?:(?![${CJK_CHARS}])[\\p{L}\\p{N}])+`, "gu");

/** Takes off the endings that keep a word from matching itself: requests, issues, queries, movies, creating, created, create. */
function stem(word: string): string {
  // Plurals of acronyms: vms, prs, apis, gpus; gas and css end in s themselves.
  if (word.length < 4) return word.replace(/(?<=.[^aeious])s$/, "");
  if (/^..[iu]s$/.test(word)) return word.slice(0, -1);
  if (word.endsWith("ies")) return word.slice(0, -2);
  const bare = /(?:ss|us|is)$/.test(word) ? word : word.replace(/(?:es|s)$/, "");
  const root = bare.replace(/(?:ing|ed)$/, "");
  return (root.length >= 4 ? root : bare).replace(/e$/, "").replace(/(?<![aeiou])y$/, "i");
}

/** A name without its separators and case. */
function spelling(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

function fullName({ tool }: Indexed<SearchableTool>): string {
  return `mcp ${tool.server} ${tool.name}`;
}

/** The pairs of neighbouring letters of a name. */
function pairs(name: string): string[] {
  const letters = spelling(name);
  return Array.from({ length: Math.max(0, letters.length - 1) }, (_, i) => letters.slice(i, i + 2));
}

/** The share of pairs two names have in common, 0 to 1. */
function similarity(a: readonly string[], b: readonly string[]): number {
  if (a.length + b.length === 0) return 0;
  const rest = [...b];
  let shared = 0;
  for (const pair of a) {
    const at = rest.indexOf(pair);
    if (at === -1) continue;
    rest.splice(at, 1);
    shared += 1;
  }
  return (2 * shared) / (a.length + b.length);
}
