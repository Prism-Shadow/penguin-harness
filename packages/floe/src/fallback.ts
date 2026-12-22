/**
 * A Floe reply as plain Markdown, for every surface that draws no components: the terminal, a
 * messaging channel, a raw transcript. Everything a block says is still said, in the order it
 * stands; a control shows its starting value, and what the reader is asked is asked in words.
 */
import { evolutionView } from "./evolution.js";
import { formatDelta, formatValue } from "./format.js";
import { asksReader, fieldsOf } from "./fill.js";
import { detectLang } from "./lang.js";
import { createFloeParser, parseFloe } from "./parser.js";
import { resolve, textOf } from "./resolve.js";
import { scopeOf } from "./scope.js";
import type {
  FloeChartProps,
  FloeChoiceProps,
  FloeComponentName,
  FloeDoc,
  FloeElement,
  FloeEvolutionProps,
  FloeLang,
  FloeNode,
  FloeOption,
  FloeProps,
  FloeScope,
  FloeSelectProps,
  FloeSliderProps,
  FloeStatProps,
} from "./types.js";

/** A chart's table in a terminal stops here and says how many rows it leaves out. */
const MAX_ROWS = 60;

const STRINGS = {
  en: {
    colon: ": ",
    open: " (",
    shut: ")",
    source: "Source",
    asOf: "as of",
    tones: { note: "Note", tip: "Tip", caution: "Caution", warning: "Warning" },
    states: { todo: "", active: "in progress", done: "done", failed: "failed" },
    pickOne: "Reply with a number or your own answer.",
    pickMany: "Reply with one or more numbers, or your own answer.",
    form: "Reply with one line for each.",
    required: "required",
    quote: (text: string) => `“${text}”`,
    more: (n: number) => `… and ${n} more rows`,
    evolution: {
      running: {
        baseline: "Self-Evolution Mode: the Agent is doing the task a first time.",
        review: "Self-Evolution Mode: the first result is being scored.",
        optimize: "Self-Evolution Mode: the Agent is being improved.",
        verify: "Self-Evolution Mode: the new version is being checked.",
        done: "Self-Evolution Mode: the run has ended.",
      },
      improved: "The Agent improved",
      kept: "The Agent is unchanged: the first result already earned full marks",
      rolled_back: "The Agent was rolled back: no new version scored higher",
      worse_check: "The Agent was rolled back: the new version did worse on a second task",
      check: (name: string, from: string, to: string, change: string) =>
        `Second task of the same kind, ${name}: ${from} → ${to} (${change})`,
      version: (from: number, to: number) =>
        from === to ? `still V${from}` : `V${from} to V${to}`,
      total: (from: string, to: string) => `total score ${from} to ${to}`,
      adopted: "adopted",
      rejected: "not adopted",
      criterion: "Criterion",
      change: "Change",
      causes: "Points were lost because:",
      lesson: "Lesson saved to",
      stop: ".",
      join: ", ",
    },
  },
  zh: {
    colon: "：",
    open: "（",
    shut: "）",
    source: "来源",
    asOf: "截至",
    tones: { note: "说明", tip: "提示", caution: "注意", warning: "警告" },
    states: { todo: "", active: "进行中", done: "已完成", failed: "失败" },
    pickOne: "回复编号，或直接写出你的答案。",
    pickMany: "可多选：回复编号，或直接写出你的答案。",
    form: "请逐行回复。",
    required: "必填",
    quote: (text: string) => `「${text}」`,
    more: (n: number) => `……另有 ${n} 行`,
    evolution: {
      running: {
        baseline: "自进化模式：Agent 正在第一次完成任务。",
        review: "自进化模式：正在给初次结果评分。",
        optimize: "自进化模式：正在改进 Agent。",
        verify: "自进化模式：正在检验新版本。",
        done: "自进化模式：本次运行已结束。",
      },
      improved: "Agent 已改进",
      kept: "Agent 保持不变：初次结果已得满分",
      rolled_back: "Agent 已回滚：没有新版本得分更高",
      worse_check: "Agent 已回滚：新版本在第二个任务上得分更低",
      check: (name: string, from: string, to: string, change: string) =>
        `第二个同类任务「${name}」：${from} → ${to}（${change}）`,
      version: (from: number, to: number) =>
        from === to ? `仍为 V${from}` : `V${from} 升至 V${to}`,
      total: (from: string, to: string) => `总分 ${from} → ${to}`,
      adopted: "已采用",
      rejected: "未采用",
      criterion: "评分项",
      change: "变化",
      causes: "失分原因：",
      lesson: "经验已保存到",
      stop: "。",
      join: "，",
    },
  },
} as const;

interface Print {
  readonly scope: FloeScope;
  readonly lang: FloeLang;
  readonly words: (typeof STRINGS)[FloeLang];
  readonly inForm: boolean;
}

/** `tight` lines sit directly under one another, as a list. */
interface Piece {
  readonly text: string;
  readonly tight?: boolean;
}

function props<N extends FloeComponentName>(node: FloeElement, print: Print): FloeProps[N] {
  return resolve(node, print.scope).props as FloeProps[N];
}

function joined(pieces: readonly Piece[]): string {
  let out = "";
  let tight = false;
  for (const piece of pieces) {
    if (piece.text.trim() === "") continue;
    if (out !== "") out += tight && piece.tight === true ? "\n" : "\n\n";
    out += piece.text;
    tight = piece.tight === true;
  }
  return out;
}

function content(node: FloeElement, print: Print): string {
  return joined(node.children.map((child) => pieceOf(child, print)));
}

function pieceOf(node: FloeNode, print: Print): Piece {
  if (node.type === "text") return { text: textOf(node, print.scope) };
  return printElement(node, print);
}

/** Bold only when there is something to embolden; line breaks would end it. */
function bold(text: string | undefined): string {
  const line = (text ?? "").replace(/\s*\n\s*/g, " ").trim();
  return line === "" ? "" : `**${line}**`;
}

function headed(heading: string, body: string): Piece {
  return { text: joined([{ text: heading }, { text: body }]) };
}

function indented(text: string): string {
  return text.replace(/\n(?=[^\n])/g, "\n   ");
}

function cell(text: string): string {
  return text.replaceAll("|", "\\|").replace(/\s*\n\s*/g, " ");
}

function table(head: readonly string[], rows: readonly (readonly string[])[]): string {
  const line = (cells: readonly string[]) => `| ${cells.map(cell).join(" | ")} |`;
  const rule = `| ${head.map((_, i) => (i === 0 ? "---" : "---:")).join(" | ")} |`;
  return [line(head), rule, ...rows.map(line)].join("\n");
}

/* ---------------------------------------------------------------------- components --- */

function stat(value: FloeStatProps, { words }: Print): Piece {
  if (value.value === undefined) return { text: "" };
  const from = value.from === undefined ? "" : `${formatValue(value.from, value.format)} → `;
  const delta =
    value.delta === undefined
      ? ""
      : `${words.open}${formatDelta(value.delta, value.format)}${words.shut}`;
  const label = value.label === undefined ? "" : `${value.label}${words.colon}`;
  const origin = [value.source, value.asOf === undefined ? "" : `${words.asOf} ${value.asOf}`]
    .filter((each) => each !== undefined && each !== "")
    .join(words.evolution.join);
  return {
    text: `- ${label}**${from}${formatValue(value.value, value.format)}**${delta}${origin === "" ? "" : ` — ${origin}`}`,
    tight: true,
  };
}

function chart(value: FloeChartProps, { words }: Print): Piece {
  if (value.series.length === 0) return { text: bold(value.title) };
  const heads = value.series.map((each) =>
    each.unit === undefined ? each.name : `${each.name}${words.open}${each.unit}${words.shut}`,
  );
  const shown = value.x.slice(0, MAX_ROWS);
  const rows = shown.map((x, i) => [
    String(x),
    ...value.series.map((each) => {
      const n = each.values[i];
      return n === null || n === undefined ? "–" : formatValue(n);
    }),
  ]);
  const left = value.x.length - shown.length;
  return {
    text: joined([
      { text: bold(value.title) },
      { text: table(["", ...heads], rows) },
      { text: left > 0 ? words.more(left) : "" },
      { text: value.source === undefined ? "" : `${words.source}${words.colon}${value.source}` },
    ]),
  };
}

function optionLines(options: readonly FloeOption[]): string {
  return options
    .map((each, i) => `${i + 1}. ${each.label}${each.note === undefined ? "" : ` — ${each.note}`}`)
    .join("\n");
}

function question(value: FloeChoiceProps, { words }: Print): Piece {
  return {
    text: joined([
      { text: bold(value.label) },
      { text: optionLines(value.options) },
      { text: value.multiple ? words.pickMany : words.pickOne },
    ]),
  };
}

/** What a control may be set to, in a few words. */
function rangeOf(node: FloeElement, value: unknown): string {
  if (node.name === "Slider") {
    const { min, max, format } = value as FloeSliderProps;
    return `${formatValue(min, format)}–${formatValue(max, format)}`;
  }
  if (node.name === "Select" || node.name === "Choice") {
    return (value as FloeSelectProps).options.map((each) => each.label).join(" / ");
  }
  return "";
}

/** A control among others: its label, its starting value and what it may be set to. */
function control(node: FloeElement, print: Print): Piece {
  const { words, scope, lang } = print;
  // `fieldsOf` reads a form's children, so the control stands in one of its own here.
  const field = fieldsOf({ ...node, name: "Form", children: [node] }, scope, lang)[0];
  if (field === undefined) return { text: "" };
  const about = [rangeOf(node, props(node, print)), field.required ? words.required : ""].filter(
    (each) => each !== "",
  );
  const note =
    about.length === 0 ? "" : `${words.open}${about.join(words.evolution.join)}${words.shut}`;
  const answer = field.answer === "" ? words.colon.trim() : `${words.colon}${field.answer}`;
  return { text: `- ${field.label}${answer}${note}`, tight: true };
}

function evolution(value: FloeEvolutionProps, { words, lang }: Print): Piece {
  const say = words.evolution;
  const { points, rows, check } = evolutionView(value);
  const total = rows.find((row) => row.total);
  const scored = total?.values.filter((each): each is number => each !== null) ?? [];
  const points_ = (n: number) => formatValue(n);
  let sentence: string = say.running[value.phase];
  if (value.outcome !== undefined) {
    const worse = value.outcome === "rolled_back" && check?.held === false;
    const parts: string[] = [worse ? say.worse_check : say[value.outcome]];
    if (value.agent !== undefined) parts.push(say.version(value.agent.from, value.agent.to));
    if (value.outcome !== "kept" && scored.length > 1) {
      parts.push(say.total(points_(scored[0]!), points_(scored.at(-1)!)));
    }
    sentence = parts.join(say.join) + say.stop;
  }
  const head = [
    say.criterion,
    ...points.map((point) =>
      point.role === "adopted" || point.role === "rejected"
        ? `${point.name}${words.open}${say[point.role]}${words.shut}`
        : point.name,
    ),
    ...(rows.some((row) => row.change !== undefined) ? [say.change] : []),
  ];
  const body = rows.map((row) => [
    `${row.name}${words.open}${points_(row.max)}${words.shut}`,
    ...row.values.map((each) => (each === null ? "–" : points_(each))),
    ...(head.length > points.length + 1
      ? [row.change === undefined ? "–" : formatDelta(row.change)]
      : []),
  ]);
  const { lesson } = value;
  const place = lesson?.kind === "agents_md" ? "AGENTS.md" : `Skill \`${lesson?.name ?? "?"}\``;
  const space = lang === "en" ? " " : lesson?.kind === "agents_md" ? " " : " ";
  return {
    text: joined([
      { text: bold(sentence) },
      { text: rows.length === 0 ? "" : table(head, body) },
      {
        text:
          check === undefined
            ? ""
            : say.check(
                check.name,
                `${points_(check.from)} / ${points_(check.max)}`,
                `${points_(check.to)} / ${points_(check.max)}`,
                formatDelta(check.change),
              ),
      },
      {
        text:
          value.causes.length === 0
            ? ""
            : `${say.causes}\n${value.causes.map((each) => `- ${each}`).join("\n")}`,
      },
      {
        text:
          lesson === undefined
            ? ""
            : `${say.lesson}${space}${place}${lesson.summary === undefined ? "" : `${words.colon}${lesson.summary}`}`,
      },
    ]),
  };
}

function printElement(node: FloeElement, print: Print): Piece {
  const { words, scope } = print;
  switch (node.name) {
    case "Card": {
      const { title, subtitle } = props<"Card">(node, print);
      const heading = [bold(title), subtitle ?? ""].filter((each) => each !== "").join(" — ");
      return headed(heading, content(node, print));
    }
    case "Tab":
      return headed(bold(props<"Tab">(node, print).label), content(node, print));
    case "Details":
      return headed(bold(props<"Details">(node, print).summary), content(node, print));
    case "Stat":
      return stat(props<"Stat">(node, print), print);
    case "Chart":
      return chart(props<"Chart">(node, print), print);
    case "Steps":
    case "Timeline": {
      const { title } = props<"Steps">(node, print);
      let place = 0;
      const items = node.children.map((child): Piece => {
        if (child.type === "text") return { text: textOf(child, scope) };
        if (child.name !== "Step") return printElement(child, print);
        place += 1;
        return { text: indented(step(child, print, `${place}. `)), tight: true };
      });
      return headed(bold(title), joined(items));
    }
    case "Step":
      return { text: step(node, print, "- "), tight: true };
    case "Event": {
      const { at, title } = props<"Event">(node, print);
      const heading = [bold(at), title ?? ""].filter((each) => each !== "").join(" ");
      const body = content(node, print);
      const text = [heading, body]
        .filter((each) => each !== "")
        .join(body.includes("\n") ? "\n\n" : " — ");
      return { text: indented(`- ${text}`), tight: true };
    }
    case "Callout": {
      const { tone, title } = props<"Callout">(node, print);
      const body = content(node, print);
      const heading = bold(
        [words.tones[tone], title ?? ""].filter((each) => each !== "").join(words.colon),
      );
      return { text: joined([{ text: heading }, { text: body }]).replace(/^/gm, "> ") };
    }
    case "Progress": {
      const { label, value, max } = props<"Progress">(node, print);
      const share = Math.round((Math.min(max, Math.max(0, value)) / max) * 100);
      const of =
        max === 100 ? "" : `${words.open}${formatValue(value)} / ${formatValue(max)}${words.shut}`;
      const lead = label === undefined ? "" : `${label}${words.colon}`;
      return { text: `- ${lead}${share}%${of}`, tight: true };
    }
    case "State":
      return { text: "" };
    case "Choice":
      return asksReader(node, print.inForm)
        ? question(props<"Choice">(node, print), print)
        : control(node, print);
    case "Slider":
    case "Select":
    case "Toggle":
    case "Input":
      return control(node, print);
    case "Form": {
      const body = content(node, { ...print, inForm: true });
      return {
        text: joined([
          { text: bold(props<"Form">(node, print).title) },
          { text: body },
          { text: words.form },
        ]),
      };
    }
    case "Button": {
      // Without a renderer a button can only offer its message.
      const { label, send } = props<"Button">(node, print);
      if (send === undefined) return { text: "" };
      const name = content(node, print).replace(/\s*\n\s*/g, " ") || label;
      // A message that ends in a space or a colon is one the reader goes on writing.
      const message = /[\s:：]$/.test(send) ? `${send.trimEnd()} …` : send;
      const said = words.quote(message);
      return {
        text: name === undefined ? `- ${said}` : `- ${name}${words.colon}${said}`,
        tight: true,
      };
    }
    case "Evolution":
      return evolution(props<"Evolution">(node, print), print);
    default:
      // Badge, Row, Stack, Grid and Tabs are their content.
      return { text: content(node, print) };
  }
}

function step(node: FloeElement, print: Print, mark: string): string {
  const { words } = print;
  const { title, state } = props<"Step">(node, print);
  const status = state === undefined ? "" : words.states[state];
  const heading = `${bold(title)}${status === "" ? "" : `${words.open}${status}${words.shut}`}`;
  const body = content(node, print);
  const text = [heading, body].filter((each) => each !== "").join(heading === "" ? "" : "\n");
  return `${mark}${text}`;
}

/* -------------------------------------------------------------------------- entries --- */

export interface FallbackOptions {
  /** The words around the reply's own; by default the language the reply is written in. */
  readonly lang?: FloeLang;
}

function printer(doc: FloeDoc, lang: FloeLang): Print {
  return { scope: scopeOf(doc), lang, words: STRINGS[lang], inForm: false };
}

/** The reply with each block written out. A reply without blocks comes back exactly as it is. */
export function toFallbackMarkdown(text: string, options: FallbackOptions = {}): string {
  const doc = parseFloe(text);
  if (doc.nodes.every((node) => node.type === "text") && doc.problems.length === 0) return text;
  const print = printer(doc, options.lang ?? detectLang(text));
  return joined(doc.nodes.map((node) => pieceOf(node, print)));
}

export interface FallbackStream {
  /** Takes the next piece of a reply and returns what can be printed now. */
  push(chunk: string): string;
  /** Returns the rest. */
  end(): string;
}

/**
 * The fallback of a reply as it arrives: prose at once, a block when it is complete. Put together,
 * the pieces are the prose as written with each block between blank lines.
 */
export function createFallbackStream(options: FallbackOptions = {}): FallbackStream {
  const parser = createFloeParser();
  let source = "";
  let done = 0;
  let written = 0;
  /** The last thing printed; undefined before the first. */
  let last: Piece | undefined;

  const print = (doc: FloeDoc): string => {
    let out = "";
    let printing: Print | undefined;
    const lead = (next: Piece) => {
      const tight = last?.tight === true && next.tight === true;
      const gap = last === undefined ? "" : tight ? "\n" : "\n\n";
      last = next;
      return gap;
    };
    for (; done < doc.nodes.length; done++) {
      const node = doc.nodes[done]!;
      if (node.type === "text") {
        const text = node.parts.map((part) => (typeof part === "string" ? part : "")).join("");
        if (text.length > written)
          out += (written === 0 ? lead({ text }) : "") + text.slice(written);
        written = text.length;
        if (node.open) return out;
      } else {
        if (node.open) return out;
        printing ??= printer(doc, options.lang ?? detectLang(source));
        const piece = printElement(node, printing);
        if (piece.text !== "") out += lead(piece) + piece.text;
      }
      written = 0;
    }
    return out;
  };

  return {
    push(chunk) {
      source += chunk;
      return print(parser.push(chunk));
    },
    end: () => print(parser.end()),
  };
}
