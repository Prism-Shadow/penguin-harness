/** Failures: a person reads what failed and what to do, not what the runtime threw. */
import {
  closing,
  expressionEnd,
  opening,
  stringsIn,
  type CodePart,
  type Source,
} from "../read/source.js";
import type { Hit, Rule, ScanContext } from "../types.js";
import { attribute, HOLE, type Child, type Element } from "../read/markup.js";

/** The names a caught error goes by. `e` counts only where a catch bound it. */
const CAUGHT = "(?:err|error|ex|exception|cause|failure)";

interface Bound {
  /** The caught error's name; "" where the catch took the message out of it. */
  readonly name: string;
  readonly at: number;
  readonly end: number;
}

/** The first parameter of the function at `from`: `(e) =>`, `async (e: Error) =>`, `function (e) {`. */
const PARAMETER =
  /^\s*(?:async\s+)?(?:function\s*[\w$]*\s*)?\(?\s*([\w$]+)\s*(?::[^)=]*)?\)?\s*(?:=>|\{)/;

/** The names a catch binds, each with the block it holds in. */
function caught(code: string): Bound[] {
  const bound: Bound[] = [];
  for (const m of code.matchAll(/\bcatch\s*\(\s*(?:([\w$]+)|\{([^}]*)\})[^)]*\)\s*(?=\{)/g)) {
    const own = m[1] ?? (/\bmessage\b(?!\s*:)/.test(m[2]!) ? "" : undefined);
    if (own !== undefined)
      bound.push({ name: own, at: m.index, end: closing(code, m.index + m[0].length) });
  }
  // `.catch((e) => …)`, `.then(ok, (e) => …)`, `onError: (e) => …`
  for (const m of code.matchAll(/\.(catch|then)\(|\bon(?:Error|Failure)\s*[:=]\s*\{?/g)) {
    let from = m.index + m[0].length;
    if (m[1] === "then") {
      from = expressionEnd(code, from) + 1;
      if (code[from - 1] !== ",") continue;
    }
    const name = PARAMETER.exec(code.slice(from, from + 200))?.[1];
    if (name !== undefined) bound.push({ name, at: from, end: expressionEnd(code, from) });
  }
  return bound;
}

/** `const [failed, setFailed] = useState(…)`, with `setFailed(e)` in a catch: the error by another name. */
const keptIn = new WeakMap<CodePart, readonly Bound[]>();
function kept(part: CodePart): readonly Bound[] {
  let found = keptIn.get(part);
  if (found === undefined) keptIn.set(part, (found = keptNames(part.code, caught(part.code))));
  return found;
}
function keptNames(code: string, bound: readonly Bound[]): Bound[] {
  if (bound.length === 0) return [];
  const names: Bound[] = [];
  for (const m of code.matchAll(
    /\bconst\s*\[\s*([\w$]+)\s*,\s*([\w$]+)\s*\]\s*=\s*(?:React\.)?useState\b/g,
  ))
    for (const call of code.matchAll(
      new RegExp(
        `(?<![\\w$.])${m[2]!.replaceAll("$", "\\$")}\\(\\s*([\\w$]+)\\s*(?:as\\s+[\\w.]+\\s*)?\\)`,
        "g",
      ),
    ))
      if (bound.some((b) => b.name === call[1] && call.index >= b.at && call.index <= b.end)) {
        names.push({ name: m[1]!, at: 0, end: code.length });
        break;
      }
  return names;
}

interface Outcome {
  readonly at: number;
  readonly end: number;
  /** The condition it is the "yes" of. */
  readonly guard: string;
}

/** The values an expression can come to: each branch of `a ? b : c`, each side of `a ?? b`. */
function outcomes(code: string, from: number, to: number, guard = ""): Outcome[] {
  let at = from;
  let end = to;
  const trim = () => {
    while (at < end && /\s/.test(code[at]!)) at++;
    while (at < end && /\s/.test(code[end - 1]!)) end--;
  };
  trim();
  while (code[at] === "(" && closing(code, at) === end - 1) {
    at++;
    end--;
    trim();
  }
  let depth = 0;
  const splits: [number, number][] = [];
  for (let i = at; i < end; i++) {
    const c = code[i]!;
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (depth !== 0) continue;
    else if (c === "?" && code[i + 1] !== "." && code[i + 1] !== "?" && code[i - 1] !== "?") {
      let nested = 0;
      let inner = 0;
      for (let j = i + 1; j < end; j++) {
        const d = code[j]!;
        if (d === "(" || d === "[" || d === "{") inner++;
        else if (d === ")" || d === "]" || d === "}") inner--;
        else if (inner !== 0) continue;
        else if (d === "?" && /[.?]/.test(code[j + 1]!)) j++;
        else if (d === "?") nested++;
        else if (d === ":" && nested-- === 0)
          return [
            ...outcomes(code, i + 1, j, code.slice(at, i)),
            ...outcomes(code, j + 1, end, guard),
          ];
      }
    } else if ((c === "|" || c === "?" || c === "&") && code[i + 1] === c) {
      splits.push([i, c === "&" ? -1 : 1]);
      i++;
    }
  }
  if (splits.length === 0) return [{ at, end, guard }];
  const found: Outcome[] = [];
  let start = at;
  for (const [i, kind] of splits) {
    // `a && b`: `a` decides, `b` shows.
    if (kind === 1) found.push(...outcomes(code, start, i, guard));
    start = i + 2;
  }
  return [...found, ...outcomes(code, start, end, guard)];
}

/** Whether the text says something of its own: two words, or a string of the page's own. */
const worded = (part: CodePart, at: number, end: number) =>
  (
    stringsIn(part, { at: part.base + at, end: part.base + end })
      .map((s) => s.text.replaceAll(HOLE, " "))
      .join(" ")
      .replace(/<[^<>]*>/g, " ")
      .match(/\p{L}{2,}/gu) ?? []
  ).length >= 2 || /\bS\.[\w.]+|(?<![\w$.])t\(/.test(part.code.slice(at, end));

/** What the scanned files say about errors, over all of them. */
interface Words {
  /** Error classes thrown with text that nobody wrote for a person. */
  readonly unworded: ReadonlySet<string>;
  /** Functions that answer with the error's own words, by the file they are in. */
  readonly echoes: ReadonlyMap<Source, ReadonlySet<string>>;
}

const wordsOf = new WeakMap<ScanContext, Words>();
function words(context: ScanContext): Words {
  const known = wordsOf.get(context);
  if (known !== undefined) return known;
  const unworded = new Set<string>();
  const own = new Map<Source, Set<string>>();
  const exported = new Map<string, boolean>();
  for (const source of context.sources) {
    const names = new Set<string>();
    own.set(source, names);
    if (!/\.(message|stack|statusText|text\()|\bString\(/.test(source.text)) continue;
    for (const part of source.code) {
      for (const m of part.code.matchAll(/\bnew\s+([A-Z]\w*(?:Error|Failure|Exception))\(/g)) {
        const from = m.index + m[0].length;
        const end = expressionEnd(part.code, from);
        if (/\.(text\(\)|statusText|message)|\bString\(/.test(part.code.slice(from, end)))
          if (!worded(part, from, end)) unworded.add(m[1]!);
      }
      for (const { name, parameter, bodies, open } of functions(part)) {
        if (parameter === undefined || !bodies.some(([a, b]) => FAST.test(part.code.slice(a, b))))
          continue;
        const bound = [{ name: parameter, at: 0, end: part.code.length }];
        const all = bodies.flatMap(([a, b]) => outcomes(part.code, a, b));
        const echo =
          all.some((o) => judge(part, o, { bound, bare: false }) !== null) &&
          all.filter((o) => worded(part, o.at, o.end)).length <= 1;
        if (echo) names.add(name);
        if (open) exported.set(name, echo && exported.get(name) !== false);
      }
    }
  }
  const open = [...exported].flatMap(([name, echo]) => (echo ? [name] : []));
  const echoes = new Map(
    context.sources.map((source) => {
      const names = new Set(own.get(source));
      if (open.length > 0 && new RegExp(`\\b(${open.join("|")})\\b`).test(source.text))
        for (const part of source.code)
          for (const m of part.code.matchAll(/\bimport\s*(?:[\w$]+\s*,\s*)?\{([^}]*)\}/g))
            for (const one of m[1]!.split(",")) {
              const [name, as = name] = one.trim().split(/\s+as\s+/);
              if (exported.get(name!)) names.add(as!);
            }
      return [source, names] as const;
    }),
  );
  const found = { unworded, echoes };
  wordsOf.set(context, found);
  return found;
}

interface Written {
  readonly name: string;
  readonly parameter: string | undefined;
  /** What it answers with: its expression, or each `return`. */
  readonly bodies: readonly [number, number][];
  /** Exported: other files may call it. */
  readonly open: boolean;
}

/**
 * The small functions of a file: one that words an error is not long. A string stands here as a
 * gap as long as itself, so no two parts of the pattern may both take blanks.
 */
function* functions(part: CodePart): Iterable<Written> {
  for (const m of part.code.matchAll(
    /\b(export\s+)?(?:async\s+)?(?:function\s+([\w$]+)\s*(?:<[^>()]*>)?\(\s*([\w$]+)?[^)]*\)\s*(?::[^{;]*)?(?=\{)|const\s+([\w$]+)\s*(?::[^=]*)?=\s*(?=[\w$(])(?:async\b\s*)?(?:\(\s*([\w$]+)(?:[^()=]|\([^()=]*\))*\)\s*(?::[^=]*)?|([\w$]+)\s*)=>)/g,
  )) {
    const from = m.index + m[0].length;
    const brace = from + /^\s*/.exec(part.code.slice(from, from + 80))![0].length;
    const block = part.code[brace] === "{";
    const end = block ? closing(part.code, brace) : expressionEnd(part.code, from);
    if (end - from > 1500) continue;
    const bodies: [number, number][] = [];
    if (!block) bodies.push([from, end]);
    else
      for (const r of part.code.slice(brace, end).matchAll(/\breturn\b/g)) {
        const at = brace + r.index + r[0].length;
        bodies.push([at, Math.min(end, expressionEnd(part.code, at))]);
      }
    yield {
      name: (m[2] ?? m[4])!,
      parameter: m[3] ?? m[5] ?? m[6],
      bodies,
      open: m[1] !== undefined,
    };
  }
}

interface Known {
  readonly bound: readonly Bound[];
  /** A name handed over whole would be turned into its words. */
  readonly bare: boolean;
  readonly words?: Words;
  readonly source?: Source;
  /** What a server answered counts too: the place shows errors. */
  readonly reply?: boolean;
}

/** What counts as the error's own words at `at`: any usual name's message and, where text is asked for, a caught name as it is. */
const patterns = new Map<string, RegExp>();
const FAST = /\.(?:message|stack|statusText|toString\(|text\()|\b(?:String|stringify)\(|\$\{/;

function sourcePattern(
  code: string,
  at: number,
  { bound, bare, words, source, reply }: Known,
): RegExp | null {
  const inside = bound.filter((b) => at >= b.at && at <= b.end).map((b) => b.name);
  const here = inside.filter((name) => name !== "");
  const any = `(?:${[CAUGHT, ...here].join("|")})`;
  const echoes = [...((source && words?.echoes.get(source)) ?? [])];
  if (!(bare && here.length > 0) && !inside.includes("") && echoes.length === 0 && !FAST.test(code))
    return null;
  const pattern = [
    `(?<![\\w$.])(?:\\(\\s*)?${any}(?:\\s+as\\s+[\\w.]+\\s*\\))?\\??\\.(?:message|stack)\\b`,
    // `query.error.message`: a hook's or a store's
    "(?<![\\w$.])[a-z][\\w$]*\\??\\.error\\??\\.(?:message|stack)\\b",
    `\\b(?:String|JSON\\.stringify)\\(\\s*${any}\\s*[,)]`,
    `(?<![\\w$.])${any}\\.toString\\(\\)`,
    `\\$\\{\\s*${any}\\s*\\}`,
    ...(bare && here.length > 0 ? [`(?:^|\\+)\\s*(?:${here.join("|")})\\s*(?=\\+|$)`] : []),
    ...(inside.includes("") ? ["^message$"] : []),
    ...(echoes.length > 0 ? [`(?<![\\w$.])(?:${echoes.join("|")})\\(\\s*${any}\\b`] : []),
    ...(reply ? ["\\bawait\\s+[\\w$]+\\.text\\(\\)", "(?<![\\w$.])[\\w$]+\\.statusText\\b"] : []),
  ].join("|");
  let known = patterns.get(pattern);
  if (known === undefined) patterns.set(pattern, (known = new RegExp(pattern)));
  return known;
}

/** An error class of the page's own carries its own words, unless it is thrown with somebody else's. */
const OWN_CLASS =
  /\binstanceof\s+(?!(?:Type|Range|Syntax|Reference|Eval|URI|Aggregate)?Error\b|DOMException\b)(?:[\w$]+\.)*([\w$]+)/;

/** The conditions of the `if`s around `at`, up to three. */
function asked(code: string, at: number): string {
  let found = "";
  let place = at;
  for (let i = 0; i < 4; i++) {
    // `if (…) return x`, `if (…) {`
    const before = code.slice(Math.max(0, place - 60), place);
    const close = /\)\s*(?:return\s*)?$/.exec(before);
    if (close !== null) {
      const end = Math.max(0, place - 60) + close.index;
      const open = opening(code, end);
      if (/\bif\s*$/.test(code.slice(Math.max(0, open - 8), open)))
        found += ` ${code.slice(open, end)}`;
    }
    place = opening(code, place);
    if (place === 0) break;
  }
  return found;
}

/** Whether one outcome hands over an error's own words: not through a function that rewords it. */
function judge(part: CodePart, { at, end, guard }: Outcome, known: Known): number | null {
  const code = part.code.slice(at, end);
  const m = sourcePattern(code, at, known)?.exec(code);
  if (m == null) return null;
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
        if (callee !== undefined && callee !== "String" && callee !== "stringify") return null;
      } else depth--;
    }
  }
  const own = OWN_CLASS.exec(`${guard} ${asked(part.code, at)}`);
  if (own !== null && !(known.words?.unworded.has(own[1]!) ?? false)) return null;
  // A sentence around it already says what failed; the detail may follow.
  return worded(part, at, end) ? null : at + m.index;
}

/** Whether `expression` can come to an error's own words, and where. */
function raw(part: CodePart, from: number, end: number, known: Known): number | null {
  for (const outcome of outcomes(part.code, from, end)) {
    const at = judge(part, outcome, known);
    if (at !== null) return at;
  }
  return null;
}

const SINK =
  /(?:\.(?:textContent|innerText|innerHTML)\s*=(?!=)\s*|(?<![\w$])(?:set\w*(?:Err|Error|Message|Failure|Problem|Notice|Note|Status)|show(?:Error|Message|Toast|Notice)|notify|alert|toast(?:Error|Message|Warning)?(?:\.\w+)?)\()/g;
/** A call that keeps what the page shows: `setState({ error: … })`, `dispatch({ … })`. */
const STATE = /(?<![\w$])(?:set[A-Z]\w*|dispatch\w*)\(/g;
const SHOWN =
  /[{,]\s*(?:error|message|text|failure|problem|notice|detail|reason)\s*(:|(?=[,}]))\s*/g;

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

/** Where text goes in. */
interface Place {
  readonly at: number;
  readonly end: number;
  /** An error handed over whole would be turned into its words. */
  readonly text: boolean;
  readonly reply: boolean;
}

function placesIn(part: CodePart): Place[] {
  const { code } = part;
  const places: Place[] = [];
  const refused = (at: number) =>
    /![\w$]+\.ok\s*\)\s*(\{[^}]*|[^;{}]*)$/.test(code.slice(Math.max(0, at - 200), at));
  const add = (at: number, end: number, text: boolean, reply = refused(at)) =>
    places.push({ at, end, text, reply });
  for (const m of code.matchAll(SINK)) {
    const from = m.index + m[0].length;
    add(
      from,
      m[0].endsWith("(") ? closing(code, from - 1) : expressionEnd(code, from),
      /=\s*$|^alert/.test(m[0]),
      /Err|Failure|Problem|toast\.error/.test(m[0]) || refused(from),
    );
  }
  for (const m of code.matchAll(STATE)) {
    const from = m.index + m[0].length;
    const end = closing(code, from - 1);
    if (end - from > 4000) continue;
    for (const key of code.slice(from, end).matchAll(SHOWN)) {
      const after = from + key.index + key[0].length;
      // `{ error }`: the name is the value.
      if (key[1] === "") {
        const name = /\w+(?=\s*$)/.exec(code.slice(from, after))!;
        add(from + name.index, after, false);
      } else add(after, Math.min(end, expressionEnd(code, after)), false);
    }
  }
  for (const [name, index] of writers(part))
    for (const m of code.matchAll(new RegExp(`(?<![\\w$.]|function\\s)${name}\\(`, "g"))) {
      let from = m.index + m[0].length;
      const end = closing(code, from - 1);
      for (let i = 0; i < index && from < end; i++) from = expressionEnd(code, from) + 1;
      if (from < end) add(from, Math.min(end, expressionEnd(code, from)), false);
    }
  return places;
}

function* hits(source: Source, part: CodePart, words: Words): Iterable<Hit> {
  const bound = caught(part.code);
  const report = (at: number): Hit => ({
    at: part.base + at,
    found: source.text
      .slice(part.base + at, part.base + at + 40)
      .split(/[\n;,]/)[0]!
      .trim(),
  });
  const places = placesIn(part);
  const seen = new Set<number>();
  for (const { at: from, end, text, reply } of places) {
    const at = raw(part, from, end, { bound, bare: text, words, source, reply });
    if (at === null || seen.has(at)) continue;
    seen.add(at);
    yield report(at);
  }
  // `const message = err instanceof Error ? err.message : String(err);` and then shown.
  const named = new Map<string, Place[]>();
  for (const place of places) {
    const name = /^\s*([\w$]+)\s*$/.exec(part.code.slice(place.at, place.end))?.[1];
    if (name !== undefined) named.set(name, [...(named.get(name) ?? []), place]);
  }
  if (named.size === 0) return;
  const names = [...named.keys()].join("|").replaceAll("$", "\\$");
  const setting = new RegExp(`(?<![\\w$.])(${names})\\s*(?::\\s*string\\s*)?=(?![=>])\\s*`, "g");
  for (const m of part.code.matchAll(setting)) {
    const from = m.index + m[0].length;
    const end = expressionEnd(part.code, from);
    const place = named.get(m[1]!)!.find((p) => p.at > end && p.at - end < 1500);
    if (place === undefined || end - from > 300) continue;
    const at = raw(part, from, end, { bound, bare: false, words, source, reply: place.reply });
    if (at !== null && !seen.has(at)) yield report(at);
  }
}

/** Says what went wrong: a failure's sentence, or one of the page's translated strings. */
const FAILS =
  /\b(could ?n[o'’]t|could not|cannot|can[’']t|unable|fail(s|ed|ure)?|error|problem|went wrong|not (loaded|saved|sent|found))\b|失败|无法|错误|出错/i;
const says = (code: string) => FAILS.test(code) || /(?<![\w$.])(?:[SBt]\.[\w.]+|t\()/.test(code);

/** Whether what stands just before this element, or before a box around it, already says what failed. */
function introduced(source: Source, element: Element): boolean {
  let box: Element | null = element;
  for (let i = 0; i < 4 && box?.parent != null; i++, box = box.parent) {
    const siblings: readonly Child[] = box.parent.children;
    const mine = siblings.findIndex((c) => c.kind === "element" && c.element === box);
    const before = siblings[mine - 1];
    if (before === undefined) continue;
    const text = (c: Child) =>
      c.kind === "text"
        ? FAILS.test(c.text)
        : c.kind === "code" && says(source.text.slice(c.range.at, c.range.end));
    if (before.kind === "element" ? before.element.children.some(text) : text(before)) return true;
  }
  return false;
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
    product: '`failureNode(error, { what: "<what> could not be <done>" })`',
    "app-tsx":
      '`setError("<what> could not be <done>. <what to do next>.")`; `console.error(error)` keeps the detail',
    "app-plain":
      '`el.textContent = "<what> could not be <done>. <what to do next>."`; `console.error(error)` keeps the detail',
    standalone:
      '`el.textContent = "<what> could not be <done>. <what to do next>."`; `console.error(error)` keeps the detail',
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
  *find(source, context) {
    const known = words(context);
    for (const part of source.code) yield* hits(source, part, known);
    for (const element of source.elements) {
      if (element.language !== "jsx") continue;
      const part = source.code.find(
        (p) => element.at >= p.base && element.at < p.base + p.code.length,
      )!;
      const read = (range: { at: number; end: number }) =>
        raw(part, range.at - part.base, range.end - part.base, {
          bound: kept(part),
          bare: false,
          words: known,
          source,
        });
      for (const child of element.children) {
        if (child.kind !== "code") continue;
        const code = part.code.slice(child.range.at - part.base, child.range.end - part.base);
        // Only an expression that is the error's words; a branch that renders elements is read there.
        if (
          /[<{]/.test(code) ||
          element.children.some((c) => c.kind === "text" && /\p{L}{2,}/u.test(c.text)) ||
          introduced(source, element)
        )
          continue;
        const at = read(child.range);
        if (at !== null) yield { at: part.base + at, found: `{${code.trim().slice(0, 40)}}` };
      }
      for (const a of element.attributes) {
        if (!a.code || !/^(title|description|message|error|text|label|body|detail)$/.test(a.name))
          continue;
        if (/[<{]/.test(part.code.slice(a.range.at - part.base, a.range.end - part.base))) continue;
        const title = a.name === "title" ? undefined : attribute(element, "title");
        if (title !== undefined) {
          if (says(source.text.slice(title.range.at, title.range.end))) continue;
        }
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
