/** What a broken attribute is repaired with. */
import { skipQuoted } from "./expr.js";
import { tagAt } from "./tags.js";

/** The text with every bracket closed: a missing one added, one that closes nothing left out. */
export function balance(text: string): string {
  const closers: Readonly<Record<string, string>> = { "[": "]", "{": "}", "(": ")" };
  const open: string[] = [];
  let out = "";
  let i = 0;
  while (i < text.length) {
    const char = text[i]!;
    if (char === '"' || char === "'" || char === "`") {
      const end = skipQuoted(text, i);
      out += text.slice(i, end);
      i = end;
      continue;
    }
    if (Object.hasOwn(closers, char)) open.push(closers[char]!);
    if (char === "]" || char === "}" || char === ")") {
      if (!open.includes(char)) {
        i++;
        continue;
      }
      while (open.at(-1) !== char) out += open.pop();
      open.pop();
    }
    out += char;
    i++;
  }
  return out + open.reverse().join("");
}

/** Index of the first known tag between two positions, outside quoted text, or -1. */
export function firstTag(text: string, from: number, to: number): number {
  let i = from;
  while (i < to) {
    const char = text[i]!;
    if (char === '"' || char === "'" || char === "`") i = skipQuoted(text, i);
    else if (char === "<" && tagAt(text, i, false).kind === "open") return i;
    else i++;
  }
  return -1;
}
