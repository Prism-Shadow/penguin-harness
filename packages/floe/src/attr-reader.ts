/** Reads one element's attributes: each value evaluated once, checked, and its problems collected. */
import { closest } from "./catalog.js";
import { evaluate, isTruthy } from "./evaluate.js";
import { closingBrace, namesIn, parseExpr } from "./expr.js";
import { toNumber, toText } from "./functions.js";
import type { FloeElement, FloeExpr, FloeIssue, FloeLang, FloeScope, FloeValue } from "./types.js";

/** Attributes of HTML and React that have no place here, and what to use instead. */
const FOREIGN: readonly (readonly [RegExp, string])[] = [
  [/^on[A-Z]/, "handlers are not run; use `bind` on a control, `set` or `send` on a Button"],
  [
    /^(style|className|class|color|width|height|size|gap|padding|variant)$/,
    "the theme decides how a block looks; use `tone` for a meaning",
  ],
  [/^(key|id|ref)$/, ""],
];

const templates = new WeakMap<FloeExpr, FloeExpr | null>();

/**
 * `label="After {years} years"`: braces in a quoted text are filled in as they are between tags,
 * when they name something the reply declares. Anything else in braces is the author's text.
 */
function withNames(expr: FloeExpr, scope: FloeScope): FloeExpr {
  if (expr.op !== "value" || typeof expr.value !== "string" || !expr.value.includes("{")) {
    return expr;
  }
  let template = templates.get(expr);
  if (template === undefined) {
    template = templateOf(expr.value);
    templates.set(expr, template);
  }
  if (template === null) return expr;
  return [...namesIn(template)].every((name) => scope.get(name) !== undefined) ? template : expr;
}

function templateOf(text: string): FloeExpr | null {
  const parts: (string | FloeExpr)[] = [];
  let from = 0;
  for (let open = text.indexOf("{"); open >= 0; open = text.indexOf("{", from)) {
    const close = closingBrace(text, open);
    const inner = close < 0 ? null : parseExpr(text.slice(open + 1, close));
    if (inner === null || !("expr" in inner) || namesIn(inner.expr).size === 0) return null;
    parts.push(text.slice(from, open), inner.expr);
    from = close + 1;
  }
  return { op: "template", parts: [...parts, text.slice(from)] };
}

/**
 * A text may be written once per language, `label={{en: "Undo", zh: "撤销"}}`, by a script that knows
 * both: the reader's own is taken, or the one there is. Any other value is left as it is.
 */
function inLang(value: FloeValue | undefined, lang: FloeLang): FloeValue | undefined {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
  const texts = value as Readonly<Record<string, FloeValue>>;
  const text = texts[lang] ?? texts.en ?? texts.zh;
  return typeof text === "string" ? text : value;
}

export class AttrReader {
  readonly issues: FloeIssue[] = [];
  private readonly used = new Set<string>();
  private readonly asked = new Set<string>();

  constructor(
    private readonly element: FloeElement,
    private readonly scope: FloeScope,
    private readonly lang: FloeLang,
  ) {}

  problem(code: string, message: string, level: FloeIssue["level"] = "error"): void {
    const { name, line } = this.element;
    const text = `<${name}>: ${message}${message.endsWith("?") ? "" : "."}`;
    this.issues.push({ level, code, message: text, line, component: name });
  }

  missing(attribute: string, example: string): void {
    this.problem("missing_attribute", `\`${attribute}\` is missing; write ${example}`);
  }

  /** The first of these attributes that was written, evaluated. */
  value(...names: string[]): FloeValue | undefined {
    for (const name of names) this.asked.add(name);
    const name = names.find((each) => Object.hasOwn(this.element.attrs, each));
    if (name === undefined) return undefined;
    const first = !this.used.has(name);
    this.used.add(name);
    const { value, problem } = evaluate(
      withNames(this.element.attrs[name]!, this.scope),
      this.scope,
      this.lang,
    );
    if (problem !== undefined && first)
      this.problem(problem.code, `in \`${name}\`, ${problem.message}`);
    return value;
  }

  /** The attribute holds a computed value, not one the author wrote out. */
  isComputed(name: string): boolean {
    const expr = this.element.attrs[name];
    return expr !== undefined && expr.op !== "value";
  }

  /** `{ [key]: text }`, or `{}` when it was not written or is empty. */
  text<Key extends string>(key: Key, ...names: string[]): { [K in Key]?: string } {
    const value = inLang(this.value(...names), this.lang);
    if (value === undefined || value === null) return {};
    if (typeof value === "object") {
      this.problem("bad_value", `\`${names[0]}\` takes text`);
      return {};
    }
    const text = toText(value);
    return text === "" ? {} : ({ [key]: text } as { [K in Key]?: string });
  }

  required(...names: string[]): string | undefined {
    const [name] = names as [string, ...string[]];
    const text = this.text(name, ...names)[name];
    if (text === undefined) this.missing(name, `${name}="…"`);
    return text;
  }

  number(...names: string[]): number | undefined {
    const value = this.value(...names);
    if (value === undefined || value === null) return undefined;
    const number = toNumber(value);
    if (number === null) {
      this.problem("bad_value", `\`${names[0]}\` takes a number, as in ${names[0]}={3}`);
      return undefined;
    }
    return number;
  }

  flag(...names: string[]): boolean {
    const value = this.value(...names);
    return value !== undefined && value !== "false" && isTruthy(value);
  }

  oneOf<Value>(
    name: string,
    values: Readonly<Record<string, Value>>,
    ...aliases: string[]
  ): Value | undefined {
    const value = this.value(name, ...aliases);
    if (value === undefined || value === null) return undefined;
    const key = toText(value).toLowerCase();
    if (Object.hasOwn(values, key)) return values[key];
    const known = Object.keys(values).filter(
      (each, i, all) => all.findIndex((other) => values[other] === values[each]) === i,
    );
    this.problem("bad_value", `\`${name}\` is one of ${known.join(", ")}`, "warning");
    return undefined;
  }

  use(...names: string[]): void {
    for (const name of names) {
      this.used.add(name);
      this.asked.add(name);
    }
  }

  useAll(): void {
    this.use(...Object.keys(this.element.attrs));
  }

  /** Names every attribute nothing asked for: it has no effect, and the author should know. */
  reportUnused(): void {
    for (const name of Object.keys(this.element.attrs)) {
      if (this.used.has(name)) continue;
      const foreign = FOREIGN.find(([pattern]) => pattern.test(name));
      if (foreign?.[1] === "") continue;
      const near = closest(name, [...this.asked]);
      const instead =
        foreign?.[1] ??
        (near !== undefined && near !== name
          ? `did you mean \`${near}\`?`
          : `it takes ${[...this.asked].filter((each) => !/^(when|visible|if)$/.test(each)).join(", ")}`);
      this.problem("unknown_attribute", `\`${name}\` has no effect; ${instead}`, "warning");
    }
  }
}
