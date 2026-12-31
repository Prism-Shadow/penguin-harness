/**
 * Ranks tools by the words of a query: a word counts for more in a tool's name than in what is said
 * about it (its server, its description, the names and descriptions of its parameters), and the more
 * the fewer tools have it. Pure.
 */

/** A tool as the ranking reads it. */
export interface SearchableTool {
  server: string;
  name: string;
  title?: string;
  description?: string;
  inputSchema: Record<string, unknown>;
}

const NAME_WEIGHT = 3;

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
  const exact = spelling(query);
  const docs = tools.map((tool) => {
    const { server, name, title = "", description = "", inputSchema } = tool;
    const said = [server, description, ...parameterText(inputSchema)].join("\n");
    // Naming a tool finds that tool, whatever else mentions the words.
    const isNamed = [name, `mcp ${server} ${name}`].some((n) => spelling(n) === exact);
    return {
      tool,
      name: findable(`${name} ${title}`),
      text: findable(said),
      score: isNamed ? 1e9 : 0,
    };
  });
  for (const word of new Set(wordsOf(query))) {
    const found = docs.filter(({ name, text }) => name.has(word) || text.has(word));
    const rarity = Math.log(1 + docs.length / found.length);
    for (const doc of found) {
      doc.score += rarity * ((doc.name.has(word) ? NAME_WEIGHT : 0) + (doc.text.has(word) ? 1 : 0));
    }
  }
  return docs
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ tool }) => tool);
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
function findable(text: string): Set<string> {
  return new Set([...wordsOf(text), ...(text.match(CJK_CHAR) ?? [])]);
}

/**
 * The words of a text, lower case and without their endings: `listPullRequests` and
 * `list_pull_requests` both give list, pull, request, and `VMs` gives vm. Chinese, Japanese and Korean, written
 * without spaces, give every pair of neighbouring characters.
 */
function wordsOf(text: string): string[] {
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
