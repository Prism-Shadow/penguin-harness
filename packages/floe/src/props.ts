/**
 * An element's written attributes as typed props: evaluated, checked, defaulted. A value that
 * cannot be used is left out and named, with how to write it; the rest of the block still draws.
 * Common other names for the same thing are read as it (`type` for `kind`, `error` for `danger`),
 * so a model that has never seen the guide still gets a block.
 */
import { chartProps, commonDigits } from "./chart.js";
import { evaluate, isTruthy } from "./evaluate.js";
import { evolutionProps } from "./evolution.js";
import { bindOf } from "./facts.js";
import { isFormat, UNKNOWN } from "./format.js";
import { toNumber, toText } from "./functions.js";
import { AttrReader } from "./attr-reader.js";
import type {
  FloeControl,
  FloeElement,
  FloeEvidence,
  FloeFigure,
  FloeInputProps,
  FloeLang,
  FloeMarkdown,
  FloeName,
  FloeOption,
  FloePropsMap,
  FloeResolved,
  FloeScope,
  FloeStatus,
  FloeTone,
  FloeValue,
} from "./types.js";

const TONES: Readonly<Record<string, FloeTone>> = {
  neutral: "neutral",
  default: "neutral",
  secondary: "neutral",
  info: "info",
  note: "info",
  tip: "info",
  primary: "info",
  success: "success",
  good: "success",
  positive: "success",
  warning: "warning",
  warn: "warning",
  caution: "warning",
  danger: "danger",
  error: "danger",
  critical: "danger",
  bad: "danger",
  negative: "danger",
};

const STATUSES: Readonly<Record<string, FloeStatus>> = {
  done: "done",
  complete: "done",
  completed: "done",
  finished: "done",
  now: "now",
  active: "now",
  current: "now",
  in_progress: "now",
  "in-progress": "now",
  todo: "todo",
  pending: "todo",
  upcoming: "todo",
  next: "todo",
};

const ALIGN = {
  start: "start",
  left: "start",
  center: "center",
  middle: "center",
  end: "end",
  right: "end",
  between: "between",
} as const;

const INPUT_TYPES: Readonly<Record<string, FloeInputProps["type"]>> = {
  text: "text",
  string: "text",
  textarea: "text",
  number: "number",
  date: "date",
  time: "time",
  email: "email",
  url: "url",
};

const SHOW = ["show", "when", "visible", "if"] as const;

/** An element's props for a scope. See `FloeResolved`. */
export function resolveProps<Name extends FloeName>(
  element: FloeElement<Name>,
  scope: FloeScope,
  lang: FloeLang = "en",
): FloeResolved<Name> {
  const read = new AttrReader(element, scope, lang);
  const shown = read.value(...SHOW);
  if (shown !== undefined && !isTruthy(shown)) return { props: null, hidden: true, issues: [] };
  const props = PROPS[element.name](read, element, scope, lang);
  read.reportUnused();
  return { props, hidden: false, issues: element.tagDone ? read.issues : [] };
}

type Build<Name extends FloeName> = (
  read: AttrReader,
  element: FloeElement,
  scope: FloeScope,
  lang: FloeLang,
) => FloePropsMap[Name] | null;

const PROPS: { [Name in FloeName]: Build<Name> } = {
  Card: (read) => ({
    ...read.text("title", "title", "label"),
    ...read.text("subtitle", "subtitle", "description"),
    ...tone(read),
    ...evidence(read),
  }),
  Row: (read) => ({ align: read.oneOf("align", ALIGN) ?? "start" }),
  Stack: () => ({}),
  Grid: (read) => {
    const columns = read.number("columns", "cols");
    return columns === undefined ? {} : { columns: Math.max(1, Math.min(4, Math.round(columns))) };
  },
  Tabs: () => ({}),
  Tab: (read, element) => ({
    label: read.required("label", "title", "name") ?? String(position(element) + 1),
  }),
  Details: (read) => ({
    title: read.required("title", "summary", "label") ?? "",
    open: read.flag("open", "defaultOpen"),
  }),
  Stat: (read, element, scope, lang) => statProps(read, element, scope, lang),
  Chart: (read, element) => {
    const chart = chartProps(read, element);
    if (chart === null) return null;
    const look = figure(read);
    return { ...chart, ...commonDigits(chart, look.format), ...look, ...evidence(read) };
  },
  Steps: (read) => ({ ...read.text("title", "title", "label") }),
  Step: (read) => ({
    ...read.text("title", "title", "label"),
    ...present("status", read.oneOf("status", STATUSES)),
  }),
  Callout: (read) => ({
    tone: tone(read, "type", "variant", "kind").tone ?? "info",
    ...read.text("title", "title", "label"),
  }),
  Progress: (read) => {
    const value = read.number("value", "percent");
    if (value === undefined) {
      read.missing("value", "value={40}");
      return null;
    }
    const max = read.number("max", "total") ?? 100;
    return {
      ...read.text("label", "label", "title"),
      value,
      max: max > 0 ? max : 100,
      ...tone(read),
      ...figure(read),
    };
  },
  Badge: (read, element, scope, lang) => ({
    label: read.text("label", "label", "text").label ?? contentText(element, scope, lang),
    tone: tone(read, "variant", "type").tone ?? "neutral",
  }),
  Timeline: (read) => ({ ...read.text("title", "title", "label") }),
  Event: (read) => ({
    ...read.text("time", "time", "date", "when"),
    ...read.text("title", "title", "label"),
    ...present("status", read.oneOf("status", STATUSES)),
    ...tone(read),
    ...evidence(read, false),
  }),
  State: (read) => {
    read.useAll();
    return {};
  },
  Slider: (read, element, scope) => {
    let min = read.number("min") ?? 0;
    let max = read.number("max") ?? 100;
    if (min > max) [min, max] = [max, min];
    if (min === max) {
      read.problem("bad_range", "`min` and `max` are the same; a Slider needs a range");
      return null;
    }
    const step = read.number("step") ?? stepFor(min, max);
    const look = figure(read);
    if (look.format === "percent" && max <= 1) {
      read.problem(
        "percent_of_one",
        `\`percent\` shows ${max} as ${max}%; for ${max * 100}% write \`format="ratio"\``,
        "warning",
      );
    }
    return {
      ...control(read, element, scope),
      ...look,
      min,
      max,
      step: step > 0 ? step : stepFor(min, max),
    };
  },
  Select: (read, element, scope) => {
    const options = optionsOf(read);
    if (options === null) return null;
    return {
      ...control(read, element, scope),
      options,
      ...read.text("placeholder", "placeholder"),
    };
  },
  Choice: (read, element, scope) => {
    const options = optionsOf(read);
    if (options === null) return null;
    const own = control(read, element, scope);
    return {
      ...own,
      options,
      multiple: read.flag("multiple"),
      // Nothing can read a pick that has no name, so all it can be is an answer.
      send: read.flag("send") || own.bind.startsWith("#"),
    };
  },
  Toggle: (read, element, scope) => control(read, element, scope),
  Input: (read, element, scope) => {
    const written = read.value("type", "kind");
    const rows = read.number("rows", "lines");
    const type = typeof written === "string" ? INPUT_TYPES[written.toLowerCase()] : undefined;
    if (written !== undefined && type === undefined) {
      read.problem(
        "bad_value",
        `\`type\` is one of ${Object.values(INPUT_TYPES)
          .filter((v, i, all) => all.indexOf(v) === i)
          .join(", ")}`,
        "warning",
      );
    }
    return {
      ...control(read, element, scope),
      type: type ?? "text",
      multiline: read.flag("multiline") || written === "textarea" || (rows ?? 1) > 1,
      ...read.text("placeholder", "placeholder"),
      ...read.text("unit", "unit", "suffix"),
      ...present("min", read.number("min")),
      ...present("max", read.number("max")),
    };
  },
  Form: (read) => ({
    ...read.text("title", "title", "label"),
    ...read.text("submit", "submit", "submitLabel", "button"),
  }),
  Button: (read, element, scope, lang) => {
    const label =
      read.text("label", "label", "text", "title").label ?? contentText(element, scope, lang);
    const send = read.text("send", "send", "fill", "message").send;
    const set = setOf(read, element);
    if (set === undefined && send === undefined && element.tagDone) {
      read.problem(
        "button_does_nothing",
        'a Button needs `send="text for the composer"` or `set={{name: value}}`',
      );
    }
    if (label === "") {
      if (send === undefined) return null;
      return { label: send, send, ...present("set", set) };
    }
    const anytime = read.flag("anytime") || undefined;
    return {
      label,
      ...present("set", set),
      ...present("send", send),
      ...present("anytime", anytime),
    };
  },
  Evolution: (read) => evolutionProps(read),
  Sessions: (read) => {
    const written = read.value("ids", "sessions");
    const ids = (Array.isArray(written) ? written : written === undefined ? [] : [written])
      .map((id) => (typeof id === "string" ? id.trim() : ""))
      .filter((id) => id !== "");
    if (written !== undefined && ids.length === 0) {
      read.problem("bad_value", '`ids` takes Session ids, as in ids={["…"]}', "warning");
    }
    return { ...read.text("title", "title", "label"), ...(ids.length > 0 ? { ids } : {}) };
  },
};

function present<Key extends string, Value>(
  key: Key,
  value: Value | undefined,
): { [K in Key]?: Value } {
  return value === undefined ? {} : ({ [key]: value } as { [K in Key]?: Value });
}

const position = (element: FloeElement): number => Number(element.id.split(".").at(-1));

function tone(read: AttrReader, ...aliases: string[]): { tone?: FloeTone } {
  return present("tone", read.oneOf("tone", TONES, ...aliases));
}

function figure(read: AttrReader): FloeFigure {
  const out: FloeFigure = { ...read.text("unit", "unit", "suffix") };
  const written = read.value("format", "currency");
  if (written !== undefined) {
    const format = toText(written).toLowerCase();
    const known = format === "%" ? "percent" : format === "currency" ? "usd" : format;
    if (isFormat(known)) out.format = known;
    else {
      read.problem(
        "bad_value",
        "`format` is number, compact, percent (12 is 12%), ratio (0.12 is 12%), or a currency code such as usd; put any other unit in `unit`",
        "warning",
      );
    }
  }
  const digits = read.number("digits", "decimals", "precision");
  if (digits !== undefined) out.digits = Math.max(0, Math.min(6, Math.round(digits)));
  return out;
}

function evidence(read: AttrReader, dated = true): FloeEvidence {
  const written = read.value("source");
  const out: FloeEvidence = {};
  let href = read.value("href", "url", "link");
  if (typeof written === "string" && written !== "") out.source = written;
  else if (written !== null && typeof written === "object" && !Array.isArray(written)) {
    const { name, title, url } = written as Record<string, FloeValue>;
    const label = toText(name ?? title ?? null);
    if (label !== "") out.source = label;
    href ??= url;
  }
  if (href === undefined && out.source !== undefined && /^https?:\/\/\S+$/i.test(out.source)) {
    href = out.source;
    out.source = new URL(out.source).hostname.replace(/^www\./, "");
  }
  if (typeof href === "string") {
    if (/^https?:\/\/\S+$/i.test(href) && URL.canParse(href)) out.href = href;
    else read.problem("bad_value", "`href` takes a full http(s) address", "warning");
  }
  const asOf = read.text("asOf", "asOf", ...(dated ? ["date", "time", "updated"] : [])).asOf;
  if (asOf !== undefined) out.asOf = asOf;
  return out;
}

const SIGNS: Readonly<Record<string, string>> = { $: "usd", "¥": "cny", "€": "eur", "£": "gbp" };

/** "$1,200.50" as a number and how it was written; null for text that is not one figure. */
export function readFigure(text: string): { value: number; figure: FloeFigure } | null {
  const match = /^\s*([-−+]?)\s*([$¥€£]?)\s*(\d[\d,]*)(\.\d+)?\s*(%?)\s*$/.exec(text);
  if (match === null) return null;
  const [, sign, currency, whole, fraction = "", percent] = match;
  const value = Number(whole!.replaceAll(",", "") + fraction) * (/[-−]/.test(sign!) ? -1 : 1);
  if (!Number.isFinite(value)) return null;
  const format = currency !== "" ? SIGNS[currency!] : percent !== "" ? "percent" : undefined;
  return {
    value,
    figure: {
      ...present("format", format),
      ...(fraction !== "" ? { digits: Math.min(6, fraction.length - 1) } : {}),
    },
  };
}

function statProps(
  read: AttrReader,
  element: FloeElement,
  scope: FloeScope,
  lang: FloeLang,
): FloePropsMap["Stat"] | null {
  const written = read.value("value", "number");
  const content = written === undefined ? contentText(element, scope, lang) : "";
  const raw = written ?? (content !== "" ? content : written);
  if (raw === undefined) {
    read.missing("value", "value={180}");
    return null;
  }
  let look = figure(read);
  let value: number | string = typeof raw === "number" ? raw : raw === null ? UNKNOWN : toText(raw);
  const parsed = typeof value === "string" ? readFigure(value) : null;
  if (parsed !== null) {
    value = parsed.value;
    look = { ...parsed.figure, ...look };
  }
  // A large amount that was worked out is an estimate: its cents say nothing.
  if (
    typeof value === "number" &&
    look.digits === undefined &&
    read.isComputed("value") &&
    Math.abs(value) >= 10_000
  ) {
    look = { ...look, digits: 0 };
  }
  const before = read.value("from", "previous", "prev", "before");
  let from =
    toNumber(before) ?? (typeof before === "string" ? readFigure(before)?.value : undefined);
  let note = read.text("note", "note", "hint", "description", "caption").note;
  const change = read.value("change", "delta", "trend");
  if (from === undefined && typeof change === "number" && typeof value === "number") {
    from = value - change;
  } else if (
    typeof change === "string" &&
    change !== "" &&
    !["up", "down", "flat"].includes(change)
  ) {
    note ??= change;
  }
  return {
    ...read.text("label", "label", "title", "name"),
    value,
    ...present("from", from ?? undefined),
    ...present(
      "better",
      read.oneOf("better", { up: "up", higher: "up", down: "down", lower: "down" } as const),
    ),
    ...present("note", note),
    ...look,
    ...tone(read),
    ...evidence(read),
  };
}

/** Whole numbers move by one; a short range moves by a hundredth of its size. */
function stepFor(min: number, max: number): number {
  if (Number.isInteger(min) && Number.isInteger(max) && max - min >= 2) return 1;
  return 10 ** Math.floor(Math.log10(max - min) - 1);
}

function control(read: AttrReader, element: FloeElement, scope: FloeScope): FloeControl {
  const { name, issue } = bindOf(element);
  read.use("bind", "name", "value", "default", "defaultValue", "checked", "initial");
  if (issue !== undefined) read.problem("bad_bind", issue);
  if (scope.get(name) === undefined) {
    read.problem("unknown_name", `\`${name}\` is not declared; add \`<State ${name}={…} />\``);
  }
  return {
    bind: name,
    ...read.text("label", "label", "question", "title"),
    ...read.text("hint", "hint", "description", "help"),
    required: read.flag("required"),
  };
}

function optionsOf(read: AttrReader): FloeOption[] | null {
  const written = read.value("options", "items", "choices");
  if (!Array.isArray(written)) {
    read.missing("options", 'options={["Staging", "Production"]}');
    return null;
  }
  const out: FloeOption[] = [];
  for (const item of written as readonly FloeValue[]) {
    const option = optionOf(item);
    if (option !== null && !out.some(({ label }) => label === option.label)) out.push(option);
  }
  if (out.length === 0) {
    read.missing("options", 'options={["Staging", "Production"]}');
    return null;
  }
  return out;
}

function optionOf(item: FloeValue): FloeOption | null {
  if (item === null) return null;
  if (typeof item !== "object") return { label: toText(item), value: item };
  if (Array.isArray(item)) return null;
  const fields = item as Readonly<Record<string, FloeValue>>;
  const label = toText(fields.label ?? fields.name ?? fields.title ?? fields.text ?? fields.value);
  if (label === "") return null;
  const value = fields.value ?? fields.id ?? label;
  const description = toText(fields.description ?? fields.hint ?? null);
  return {
    label,
    value: typeof value === "object" ? label : (value ?? label),
    ...(description !== "" ? { description } : {}),
  };
}

function setOf(
  read: AttrReader,
  element: FloeElement,
): Readonly<Record<string, FloeValue>> | undefined {
  const written = read.value("set");
  if (written === undefined) return undefined;
  if (written === null || typeof written !== "object" || Array.isArray(written)) {
    if (element.tagDone) {
      read.problem(
        "bad_value",
        "`set` takes the names to change, as in set={{nights: nights + 1}}",
      );
    }
    return undefined;
  }
  return written as Readonly<Record<string, FloeValue>>;
}

// ------------------------------------------------------------------ text

/** A computed number in a sentence: plain digits, as few as it needs. */
function inSentence(value: FloeValue): string {
  if (value === null) return UNKNOWN;
  if (typeof value !== "number") return toText(value);
  const digits = Math.abs(value) >= 1 || value === 0 ? 2 : 4;
  return toText(Number(value.toFixed(digits))).replace("-", "−");
}

/** A Markdown node's text with its expressions filled in. */
export function markdownOf(node: FloeMarkdown, scope: FloeScope, lang: FloeLang = "en"): string {
  return node.parts
    .map((part) => {
      if (typeof part === "string") return part;
      // `/users/{id}`: a name nobody declared was never an expression.
      if (part.op === "name" && scope.get(part.name) === undefined) return `{${part.name}}`;
      return inSentence(evaluate(part, scope, lang).value);
    })
    .join("");
}

/** The words inside a tag that takes a label, on one line. */
export function contentText(element: FloeElement, scope: FloeScope, lang: FloeLang): string {
  return element.children
    .map((child) =>
      child.kind === "markdown" ? markdownOf(child, scope, lang) : contentText(child, scope, lang),
    )
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}
