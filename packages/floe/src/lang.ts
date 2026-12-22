/** The language Floe's own words take around a reply: the reply's, read from its text. */
import type { FloeLang } from "./types.js";

const CJK = /\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}/gu;
const LATIN = /\p{Script=Latin}/gu;

/** zh when CJK characters are at least half as many as Latin letters outside code and tags. */
export function detectLang(markdown: string): FloeLang {
  const text = markdown
    .replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n {0,3}\1[ \t]*(?=\n|$)|$)/gm, " ")
    .replace(/`[^`\n]*`/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    // A tag's own words are English whatever the reply is; its quoted text is the reply's.
    .replace(/<\/?[A-Z][A-Za-z]*|[A-Za-z]+(?==["'{])/g, " ");
  const cjk = text.match(CJK)?.length ?? 0;
  const latin = text.match(LATIN)?.length ?? 0;
  return cjk > 0 && cjk * 2 >= latin ? "zh" : "en";
}
