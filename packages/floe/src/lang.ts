/** Which language a reply is written in: its prose and the texts in its attributes decide. */
import type { FloeDoc, FloeExpr, FloeLang, FloeNode, FloeValue } from "./types.js";

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu;
const LATIN = /\p{Script=Latin}/gu;

/** zh when Chinese characters are at least half as many as Latin letters. */
export function detectLang(doc: FloeDoc): FloeLang {
  const text = doc.nodes
    .map(textOf)
    .join(" ")
    .replace(/(`{3,}|~{3,})[\s\S]*?\1/g, " ")
    .replace(/`[^`\n]*`/g, " ")
    .replace(/https?:\/\/\S+/g, " ");
  const cjk = text.match(CJK)?.length ?? 0;
  const latin = text.match(LATIN)?.length ?? 0;
  return cjk > 0 && cjk * 2 >= latin ? "zh" : "en";
}

function textOf(node: FloeNode): string {
  if (node.kind === "markdown") {
    return node.parts.map((part) => (typeof part === "string" ? part : "")).join("");
  }
  // `tone="warning"`, `format="usd"`: one lower-case word is a setting, not language.
  const attrs = Object.values(node.attrs)
    .map(textIn)
    .filter((text) => !/^[a-z_]*$/.test(text));
  return [...attrs, ...node.children.map(textOf)].join(" ");
}

function textIn(expr: FloeExpr): string {
  if (expr.op === "value") return textOfValue(expr.value);
  if (expr.op === "array") return expr.items.map(textIn).join(" ");
  if (expr.op === "object") return expr.entries.map(([, value]) => textIn(value)).join(" ");
  if (expr.op === "template") {
    return expr.parts.map((part) => (typeof part === "string" ? part : "")).join(" ");
  }
  return "";
}

function textOfValue(value: FloeValue): string {
  if (typeof value === "string") return value;
  if (value === null || typeof value !== "object") return "";
  return Object.values(value).map(textOfValue).join(" ");
}
