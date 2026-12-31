/** Utility classes: which strings carry them, and what each one is once its variants are off. */

export interface ClassToken {
  /** As written: `md:hover:z-10`. */
  readonly token: string;
  readonly variants: readonly string[];
  /** Without variants and `!`: `z-10`. */
  readonly utility: string;
  readonly at: number;
  /** Where the string it is written in starts: classes of one string are worn together. */
  readonly list: number;
  /** In a string that is worn only sometimes: `on ? "a" : "b"`, `on && "a"`, `{ a: on }`. */
  readonly sometimes?: true;
}

/** Splits `md:[&>svg]:size-4!` on its top-level colons. */
export function parseClass(token: string, at: number, list = at): ClassToken {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < token.length; i++) {
    const c = token[i]!;
    if (c === "[" || c === "(") depth++;
    else if (c === "]" || c === ")") depth--;
    else if (c === ":" && depth === 0) {
      parts.push(token.slice(from, i));
      from = i + 1;
    }
  }
  return { token, variants: parts, utility: token.slice(from).replace(/^!|!$/g, ""), at, list };
}

const SINGLE = new Set(
  (
    "absolute antialiased block blur border capitalize collapse container contents fixed flex grid " +
    "group grow hidden inline invisible isolate italic lowercase outline peer relative resize ring " +
    "rounded shadow shrink static sticky table transition truncate underline uppercase visible"
  ).split(" "),
);

/** Whether a word is spelled like a class; prose has capitals, commas and bare words. */
function shaped(word: string): boolean {
  let depth = 0;
  let plain = true;
  for (const c of word) {
    if (c === "[" || c === "(") {
      depth++;
      plain = false;
    } else if (c === "]" || c === ")") {
      if (depth-- === 0) return false;
    } else if (depth === 0) {
      if (!/[a-z0-9\-:/.!@*%_&>+~]/.test(c)) return false;
      if ("-:/@".includes(c)) plain = false;
    }
  }
  if (depth !== 0 || !/[a-z]/.test(word) || /^[.:/,]|[.:,/]$/.test(word)) return false;
  return !plain || SINGLE.has(word.replace(/^!|!$/g, ""));
}

/** The classes in `text`; `hole` marks what is computed, and a word touching it is left out. */
export function classesIn(text: string, at: number, hole: string, known: boolean): ClassToken[] {
  const words = [...text.matchAll(/\S+/g)].filter((m) => !m[0].includes(hole));
  if (!known && !words.every((m) => shaped(m[0]))) return [];
  return words.map((m) => parseClass(m[0], at + m.index, at));
}
