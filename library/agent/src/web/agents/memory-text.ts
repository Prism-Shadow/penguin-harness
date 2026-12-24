/**
 * What a memory says, taken apart for reading (pure, unit-tested in test/memory-text.test.ts).
 *
 * An Agent writes a memory as a fact with a one-line description in its frontmatter, and for
 * corrections and decisions adds `**Why:**` and `**How to apply:**` lines (core's default memory
 * prompt). Read as plain Markdown the two run together, and the first paragraph often repeats the
 * description that already stands over it.
 */
import type { MemoryFileInfo } from "../../types";

/** One stretch of a memory's text, in the order it was written. */
export interface MemoryPart {
  /** What the stretch is, where its writer said so. */
  label?: "why" | "apply";
  /** Markdown. */
  text: string;
}

/** The sentence a memory goes by: its description; its name where it has none. */
export function memorySentence(file: Pick<MemoryFileInfo, "title" | "description">): string {
  return file.description.trim() || file.title;
}

/** The names of the two labels: as the prompt asks for them, and as an Agent that writes Chinese puts them. */
const WHY = "why|原因|为什么";
const APPLY = "how to apply|如何应用|怎么用|如何使用";
/** What may stand before a label at the start of its line: a list's bullet or number, a quote's mark. */
const MARK = "^[ \\t]*(?:(?:[-*+]|\\d+[.)])[ \\t]+|>[ \\t]?)*";
/** A label at the start of a line, or in bold anywhere: a word in a sentence is no label. */
const LABEL = new RegExp(
  `(?:${MARK}(${WHY}|${APPLY})[ \\t]*[:：]|(?:${MARK})?\\*\\*(${WHY}|${APPLY})[ \\t]*(?:[:：]\\*\\*|\\*\\*[ \\t]*[:：]))[ \\t]*`,
  "gimu",
);
/** The second label on the line of the first, unmarked: "Why: … How to apply: …". */
const APPLY_INLINE = new RegExp(`\\s(?:${APPLY})[ \\t]*[:：][ \\t]*`, "iu");

const FRONTMATTER = /^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n?/;

/** Two sentences are the same to a reader whatever ends them or marks them. */
const plain = (text: string): string =>
  text
    .replace(/[*_`]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.。!！;；]+$/u, "");

export function memoryParts(content: string, sentence: string): MemoryPart[] {
  const body = content.replace(FRONTMATTER, "").trim();
  const parts: MemoryPart[] = [];
  const add = (text: string, label?: MemoryPart["label"]): void => {
    const trimmed = text.trim();
    if (trimmed !== "")
      parts.push(label === undefined ? { text: trimmed } : { label, text: trimmed });
  };

  // A fenced block holds whatever it holds: a memory with one is read as it was written.
  const labels = /```|~~~/.test(body) ? [] : [...body.matchAll(LABEL)];
  const lead = labels.length === 0 ? body : body.slice(0, labels[0]!.index);
  const [first = "", ...rest] = lead.trim().split(/\n\s*\n/);
  add(plain(first) === plain(sentence) ? rest.join("\n\n") : lead);

  labels.forEach((match, i) => {
    const after = body.slice(match.index + match[0].length, labels[i + 1]?.index);
    // The label left the quote, and so do the lines that went on in it.
    const text = /^[ \t]*>/.test(match[0]) ? after.replace(/^[ \t]*>[ \t]?/gm, "") : after;
    const label = new RegExp(`^(?:${APPLY})$`, "iu").test(match[1] ?? match[2]!) ? "apply" : "why";
    const inline = label === "why" ? APPLY_INLINE.exec(text) : null;
    if (inline === null) return add(text, label);
    add(text.slice(0, inline.index), "why");
    add(text.slice(inline.index + inline[0].length), "apply");
  });
  return parts;
}
