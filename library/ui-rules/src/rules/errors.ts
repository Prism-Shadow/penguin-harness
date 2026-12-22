/** Failures: a person reads what failed and what to do, not what the runtime threw. */
import { closing, expressionEnd, stringsIn, type CodePart, type Source } from "../read/source.js";
import type { Hit, Rule } from "../types.js";
import { HOLE } from "../read/markup.js";

/** The names a caught error goes by. `e` counts only where a catch bound it. */
const CAUGHT = "(?:err|error|ex|exception|cause|failure)";

interface Bound {
  readonly name: string;
  readonly at: number;
  readonly end: number;
}

/** The names a catch binds, each with the block it holds in. */
function caught(code: string): Bound[] {
  return [
    ...code.matchAll(
      /\bcatch\s*\(\s*(\w+)[^)]*\)\s*(?=\{)|\.catch\((?=\s*(?:async\s*)?\(?\s*(\w+)\s*(?::[^)=]*)?\)?\s*=>)/g,
    ),
  ].map((m) => {
    const open = m[1] !== undefined ? m.index + m[0].length : m.index + m[0].length - 1;
    return { name: m[1] ?? m[2]!, at: m.index, end: closing(code, open) };
  });
}

/** What counts as the error's own words at `at`: any usual name's message and, where text is asked for, a caught name as it is. */
function sourcePattern(bound: readonly Bound[], at: number, bare: boolean): RegExp {
  const here = bound.filter((b) => at >= b.at && at <= b.end).map((b) => b.name);
  const any = `(?:${[CAUGHT, ...here].join("|")})`;
  return new RegExp(
    `(?<![\\w$.])(?:\\(\\s*)?${any}(?:\\s+as\\s+[\\w.]+\\s*\\))?\\??\\.(?:message|stack)\\b|\\bString\\(\\s*${any}\\s*\\)|(?<![\\w$.])${any}\\.toString\\(\\)|\\$\\{\\s*${any}\\s*\\}|(?:^|\\+)\\s*${bare && here.length > 0 ? `(?:${here.join("|")})` : "(?!)"}\\s*(?=\\+|$)`,
  );
}

/** Whether `expression` hands over an error's own words: not through a function that rewords it. */
function raw(
  part: CodePart,
  from: number,
  end: number,
  bound: readonly Bound[],
  bare = false,
): number | null {
  const code = part.code.slice(from, end);
  const m = sourcePattern(bound, from, bare).exec(code);
  if (m === null) return null;
  // Inside another call the words are that function's to choose, and as a key they pick a sentence.
  let depth = 0;
  for (let i = m.index - 1; i >= 0; i--) {
    if (code[i] === ")" || code[i] === "]") depth++;
    else if (code[i] === "[") {
      if (depth === 0) return null;
      depth--;
    } else if (code[i] === "(") {
      if (depth === 0) {
        const callee = /([\w$]+)\s*$/.exec(code.slice(0, i))?.[1];
        if (callee !== undefined && callee !== "String") return null;
      } else depth--;
    }
  }
  // `e instanceof ImportError ? e.message : …`: an error class of the page's own carries its own words.
  if (
    /\binstanceof\s+(?!(?:Type|Range|Syntax|Reference|Eval|URI|Aggregate)?Error\b|DOMException\b)[\w.]+(?:\s*&&[^?:]*)?\s*\?\s*\(?\s*$/.test(
      code.slice(0, m.index),
    )
  )
    return null;
  // A sentence around it already says what failed; the detail may follow.
  const words = stringsIn(part, { at: part.base + from, end: part.base + end })
    .map((s) => s.text.replaceAll(HOLE, " "))
    .join(" ")
    .replace(/<[^<>]*>/g, " ");
  if (
    (words.match(/\p{L}{2,}/gu) ?? []).length >= 2 ||
    /\bS\.[\w.]+|\bt\(/.test(code.slice(0, m.index))
  )
    return null;
  return from + m.index;
}

const SINK =
  /(?:\.(?:textContent|innerText|innerHTML)\s*=(?!=)\s*|(?<![\w$])(?:set\w*(?:Err|Error|Message|Failure|Problem|Notice|Status)|show(?:Error|Message|Toast|Notice)|notify|alert|toast(?:Error|Message|Warning)?(?:\.\w+)?)\()/g;

/** Functions of the page that put an argument into it as text, with which argument: `problem(message)`. */
function writers(part: CodePart): [string, number][] {
  const found: [string, number][] = [];
  for (const m of part.code.matchAll(
    /\bfunction\s+(\w+)\s*\(([^)]*)\)\s*(?=\{)|\bconst\s+(\w+)\s*=\s*\(?([\w\s,]*)\)?\s*=>\s*/g,
  )) {
    const from = m.index + m[0].length;
    const body = part.code.slice(
      from,
      part.code[from] === "{" ? closing(part.code, from) : expressionEnd(part.code, from),
    );
    (m[2] ?? m[4] ?? "").split(",").forEach((parameter, i) => {
      const name = /^\s*([\w$]+)/.exec(parameter)?.[1];
      if (
        name !== undefined &&
        new RegExp(`\\.(?:textContent|innerText|innerHTML)\\s*=\\s*${name}\\s*[;,\\n})|]`).test(
          `${body}\n`,
        )
      )
        found.push([m[1] ?? m[3]!, i]);
    });
  }
  return found;
}

function* hits(source: Source, part: CodePart): Iterable<Hit> {
  const bound = caught(part.code);
  const report = (at: number): Hit => ({
    at: part.base + at,
    found: source.text
      .slice(part.base + at, part.base + at + 40)
      .split(/[\n;,]/)[0]!
      .trim(),
  });

  /** Where text goes in, and whether an error handed over whole would be turned into its words. */
  const places: [number, number, boolean][] = [];
  for (const m of part.code.matchAll(SINK)) {
    const from = m.index + m[0].length;
    places.push([
      from,
      m[0].endsWith("(") ? closing(part.code, from - 1) : expressionEnd(part.code, from),
      /=\s*$|^alert/.test(m[0]),
    ]);
  }
  for (const [name, index] of writers(part))
    for (const m of part.code.matchAll(new RegExp(`(?<![\\w$.]|function\\s)${name}\\(`, "g"))) {
      let from = m.index + m[0].length;
      const end = closing(part.code, from - 1);
      for (let i = 0; i < index && from < end; i++) from = expressionEnd(part.code, from) + 1;
      if (from < end) places.push([from, Math.min(end, expressionEnd(part.code, from)), false]);
    }
  for (const [from, end, text] of places) {
    const at = raw(part, from, end, bound, text);
    if (at !== null) yield report(at);
  }
  // `const message = err instanceof Error ? err.message : String(err);` and then shown.
  for (const m of part.code.matchAll(/\b(?:const|let)\s+(\w+)\s*(?::\s*string\s*)?=\s*/g)) {
    const from = m.index + m[0].length;
    const end = expressionEnd(part.code, from);
    const at = end - from > 300 ? null : raw(part, from, end, bound);
    if (at === null) continue;
    const name = new RegExp(`^\\s*${m[1]}\\s*$`);
    if (places.some(([a, b]) => a > end && a - end < 1500 && name.test(part.code.slice(a, b))))
      yield report(at);
  }
}

export const rawError: Rule = {
  id: "raw-error",
  level: "problem",
  weight: 82,
  surfaces: ["product", "app-tsx", "app-plain", "standalone"],
  says: "raw error shown to the person",
  why: "“Failed to fetch” tells them neither what went wrong nor what to do next.",
  how: "A caught error's message, stack or string put in the page on its own; a sentence beside it, or a function that words it, settles it.",
  instead: {
    product: '`failureNode(error, { what: "the ticket could not be saved" })`',
    "app-tsx":
      '`setError("The ticket could not be saved. Check the connection and try again.")`; `console.error(error)` keeps the detail',
    "app-plain":
      '`el.textContent = "The ticket could not be saved. Check the connection and try again."`; `console.error(error)` keeps the detail',
    standalone:
      '`el.textContent = "The form could not be sent. Check the connection and try again."`; `console.error(error)` keeps the detail',
  },
  bad: {
    surface: "app-plain",
    path: "ui/app.js",
    text: "try {\n  await save();\n} catch (e) {\n  status.textContent = e instanceof Error ? e.message : String(e);\n}\n",
  },
  good: {
    surface: "app-plain",
    path: "ui/app.js",
    text: 'try {\n  await save();\n} catch (e) {\n  console.error(e.message);\n  status.textContent = "The ticket could not be saved. Try again.";\n}\n',
  },
  *find(source) {
    for (const part of source.code) yield* hits(source, part);
    for (const element of source.elements) {
      if (element.language !== "jsx") continue;
      const part = source.code.find(
        (p) => element.at >= p.base && element.at < p.base + p.code.length,
      )!;
      const read = (range: { at: number; end: number }) =>
        raw(part, range.at - part.base, range.end - part.base, []);
      for (const child of element.children) {
        if (child.kind !== "code") continue;
        const code = part.code.slice(child.range.at - part.base, child.range.end - part.base);
        // Only an expression that is the error's words; a branch that renders elements is read there.
        if (
          /[<{]/.test(code) ||
          element.children.some((c) => c.kind === "text" && /\p{L}{2,}/u.test(c.text))
        )
          continue;
        const at = read(child.range);
        if (at !== null) yield { at: part.base + at, found: `{${code.trim().slice(0, 40)}}` };
      }
      for (const a of element.attributes) {
        if (!a.code || !/^(title|description|message|error|text|label|body|detail)$/.test(a.name))
          continue;
        if (/[<{]/.test(part.code.slice(a.range.at - part.base, a.range.end - part.base))) continue;
        const at = read(a.range);
        if (at !== null)
          yield {
            at: a.at,
            found: `${a.name}={${source.text.slice(a.range.at, a.range.end).trim().slice(0, 30)}}`,
          };
      }
    }
  },
};
