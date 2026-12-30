/**
 * A reply as plain Markdown, for a surface that draws no blocks: the terminal, a messaging
 * channel, a Web App with the plugin off. Every fact of a block is kept (a chart is its table, a
 * control its current value) and nothing reads like markup.
 */
import { FLOE_NAMES } from "./catalog.js";
import {
  evolutionCheckResult,
  evolutionSentence,
  evolutionVersions,
  judgedBlind,
} from "./evolution.js";
import { answerText, fieldsIn, type FloeField } from "./form.js";
import { formatChange, formatFigure, UNKNOWN } from "./format.js";
import { detectLang } from "./lang.js";
import { parseFloe } from "./parser.js";
import { contentText, markdownOf, resolveProps } from "./props.js";
import type { Reported } from "./reported.js";
import { createScope } from "./scope.js";
import type {
  FloeChartProps,
  FloeElement,
  FloeEvidence,
  FloeEvolutionProps,
  FloeEvolutionScore,
  FloeFigure,
  FloeLang,
  FloeName,
  FloeNode,
  FloePropsMap,
  FloeScope,
  FloeValue,
} from "./types.js";

/** Rows of a chart's table; a longer one is thinned out evenly. */
const MAX_ROWS = 24;

const WORDS = {
  en: {
    colon: ": ",
    was: (text: string) => `was ${text}`,
    source: "Source: ",
    note: (text: string) => ` (${text})`,
    join: ", ",
    value: "Value",
    rows: (shown: number, all: number) => `${shown} of ${all} rows`,
    status: { done: "done", now: "in progress", todo: "" },
    tone: {
      neutral: "Note",
      info: "Note",
      success: "Done",
      warning: "Warning",
      danger: "Important",
    },
    required: "required",
    pickOne: "Reply with one of these, or in your own words.",
    pickMany: "Reply with any of these, or in your own words.",
    fill: "Reply with one line per question.",
    send: (text: string) => `Reply “${text}”`,
    criterion: "Criterion",
    change: "Change",
    notAdopted: "not adopted",
    task: (title: string) =>
      `Your own result had next to nothing left to improve, so a harder task was scored: “${title}”.`,
    better: "What is better",
    check: { sibling: "Another task of the same kind", retest: "The same task again" },
    checked: {
      sibling: { higher: "higher", same: "not worse", lower: "worse" },
      retest: { higher: "higher", same: "not higher", lower: "worse" },
    },
    blind: "The judges scored without knowing which answer was the new one.",
    causes: "Why points were lost",
    skill: "Saved as the Skill",
    agentsMd: "Saved in AGENTS.md",
    judged: (kept: boolean) => `scored by ${kept ? "reviewers" : "judges"}`,
    allOpinion: (kept: boolean) => `All points are the ${kept ? "reviewers'" : "judges'"} opinion`,
    unverified: "not verified",
    measured: "measured",
    trials: "Trials passed",
    situations: "Situations handled",
    notHandled: "Situations the first result did not handle",
    corrected: "What was corrected",
    stillOpen: "Situations still not handled",
    reasons: "Why not adopted",
    untested: (n: number) =>
      `${n} ${n === 1 ? "file was" : "files were"} changed without a test since then.`,
  },
  zh: {
    colon: "：",
    was: (text: string) => `之前 ${text}`,
    source: "来源：",
    note: (text: string) => `（${text}）`,
    join: "，",
    value: "数值",
    rows: (shown: number, all: number) => `共 ${all} 行，显示 ${shown} 行`,
    status: { done: "已完成", now: "进行中", todo: "" },
    tone: { neutral: "说明", info: "说明", success: "完成", warning: "注意", danger: "重要" },
    required: "必填",
    pickOne: "回复其中一项，或直接写出你的答案。",
    pickMany: "可多选；回复选项，或直接写出你的答案。",
    fill: "请逐行回答。",
    send: (text: string) => `可回复「${text}」`,
    criterion: "评分项",
    change: "变化",
    notAdopted: "未采用",
    task: (title: string) =>
      `你自己的结果几乎没有可提高的地方，所以打分的是一道更难的同类题：「${title}」。`,
    better: "哪里更好了",
    check: { sibling: "同类检验题", retest: "同题重测" },
    checked: {
      sibling: { higher: "提高了", same: "没有变差", lower: "变差了" },
      retest: { higher: "提高了", same: "没有提高", lower: "变差了" },
    },
    blind: "评委打分时不知道哪一份是改进后的。",
    causes: "丢分原因",
    skill: "已保存为 Skill",
    agentsMd: "已写入 AGENTS.md",
    judged: (kept: boolean) => `由${kept ? "复核者" : "评委"}打分`,
    allOpinion: (kept: boolean) => `得分全部是${kept ? "复核者" : "评委"}的判断`,
    unverified: "未核实",
    measured: "实测",
    trials: "通过的测试",
    situations: "能应对的情境",
    notHandled: "初版没能应对的情境",
    corrected: "改正了什么",
    stillOpen: "仍未能应对的情境",
    reasons: "未采用的原因",
    untested: (n: number) => `此后有 ${n} 个文件未经测试就改过。`,
  },
} as const;

const MAYBE = new RegExp(`^[ \\t]*<(?:${FLOE_NAMES.join("|")})[\\s/>]`, "m");

/** A cheap test: may this text contain a block at all? */
export const hasFloe = (text: string): boolean => text.includes("<") && MAYBE.test(text);

export interface FallbackOptions {
  /** Default: the language the reply is written in. */
  lang?: FloeLang;
  /** What the reader changed. */
  changes?: Readonly<Record<string, FloeValue>>;
  /**
   * What the reply's turn reported of a self-evolution run; no other card of one becomes text. A
   * reply of a conversation always comes with it. Without it the text is the page's own.
   */
  reported?: Reported;
}

/** The reply with every block as readable Markdown. A reply without blocks comes back unchanged. */
export function toFallback(text: string, options: FallbackOptions = {}): string {
  if (!hasFloe(text)) return text;
  const doc = parseFloe(text);
  const lang = options.lang ?? detectLang(doc);
  return new Writer(createScope(doc, options.changes), lang).blocks(
    options.reported?.keep(doc.nodes) ?? doc.nodes,
    false,
  );
}

/** One block as text. */
export function elementFallback(element: FloeElement, scope: FloeScope, lang: FloeLang): string {
  return new Writer(scope, lang).blocks([element], false);
}

/**
 * The text of the blocks in `block`, a piece of a reply that begins after `before`. State the
 * earlier part declared is read from it.
 */
export function blockFallback(before: string, block: string, reported?: Reported): string {
  const earlier = parseFloe(before);
  const doc = parseFloe(block);
  const known = new Set(earlier.state.map(({ name }) => name));
  const own = doc.state.filter(({ name }) => name.startsWith("#") || !known.has(name));
  const scope = createScope({ state: [...earlier.state, ...own] });
  return new Writer(scope, detectLang(parseFloe(before + block))).blocks(
    reported?.keep(doc.nodes) ?? doc.nodes,
    false,
  );
}

class Writer {
  constructor(
    private readonly scope: FloeScope,
    private readonly lang: FloeLang,
  ) {}

  private get words(): (typeof WORDS)[FloeLang] {
    return WORDS[this.lang];
  }

  /** Blocks with a blank line between them; list items that follow each other are one list. */
  blocks(nodes: readonly FloeNode[], inForm: boolean): string {
    let out = "";
    let wasItem = false;
    for (const node of nodes) {
      const text =
        node.kind === "markdown"
          ? markdownOf(node, this.scope, this.lang)
          : this.element(node, inForm);
      if (text.trim() === "") continue;
      const isItem = node.kind === "element" && text.startsWith("- ");
      if (out !== "") out += wasItem && isItem ? "\n" : "\n\n";
      out += text;
      wasItem = isItem;
    }
    return out;
  }

  private element(node: FloeElement, inForm: boolean): string {
    const { props, hidden } = resolveProps(node, this.scope, this.lang);
    if (hidden || node.name === "State") return "";
    // A block without what it needs still says what it is about.
    if (props === null) return this.titleOf(node);
    const as = <Name extends FloeName>(): FloePropsMap[Name] => props as FloePropsMap[Name];
    const inside = (): string => this.blocks(node.children, inForm);
    switch (node.name) {
      case "Row":
      case "Stack":
      case "Grid":
      case "Tabs":
        return inside();
      case "Card": {
        const { title, subtitle, ...rest } = as<"Card">();
        return paragraphs(bold(title), subtitle, inside(), this.evidence(rest));
      }
      case "Tab":
        return paragraphs(bold(as<"Tab">().label), inside());
      case "Details":
        return paragraphs(bold(as<"Details">().title), inside());
      case "Steps":
        return paragraphs(bold(as<"Steps">().title), this.steps(node, inForm));
      case "Step":
        return this.step(node, "- ", inForm);
      case "Timeline":
        return paragraphs(bold(as<"Timeline">().title), inside());
      case "Event": {
        const { time, title, status, ...rest } = as<"Event">();
        const head = [bold(time), title]
          .filter((part) => part !== undefined && part !== "")
          .join(" ");
        const state = this.status(status);
        return item("- ", head + state, paragraphs(inside(), this.evidence(rest)));
      }
      case "Callout": {
        const { tone, title } = as<"Callout">();
        const word = this.words.tone[tone];
        const text = paragraphs(
          bold(title === undefined ? word : `${word}${this.words.colon}${title}`),
          inside(),
        );
        return text
          .split("\n")
          .map((line) => `> ${line}`.trimEnd())
          .join("\n");
      }
      case "Badge":
        return bold(as<"Badge">().label) ?? "";
      case "Stat":
        return this.stat(as<"Stat">());
      case "Progress": {
        const { label, value, max, ...look } = as<"Progress">();
        const share = formatFigure(
          Math.round((value / max) * 100),
          { format: "percent" },
          this.lang,
        );
        const written = `${this.figure(value, look)} / ${this.figure(max, look)}`;
        return this.line(label, max === 100 ? share : `${written}${this.words.note(share)}`);
      }
      case "Chart":
        return this.chart(as<"Chart">());
      case "Slider":
      case "Select":
      case "Toggle":
      case "Input":
      case "Choice":
        return this.control(node, inForm);
      case "Form": {
        const { title } = as<"Form">();
        const asks = fieldsIn(node.children, this.scope).length > 0;
        return paragraphs(
          bold(title),
          this.blocks(node.children, true),
          asks ? this.words.fill : "",
        );
      }
      case "Button": {
        const { send, label } = as<"Button">();
        if (send === undefined) return "";
        return this.line(label, this.words.send(send.trim()));
      }
      case "Evolution":
        return this.evolution(as<"Evolution">());
    }
  }

  private titleOf(node: FloeElement): string {
    for (const name of ["title", "label"]) {
      const expr = node.attrs[name];
      if (expr?.op === "value" && typeof expr.value === "string") return bold(expr.value) ?? "";
    }
    return contentText(node, this.scope, this.lang);
  }

  private figure(value: number | string | null, look: FloeFigure): string {
    return formatFigure(value, look, this.lang);
  }

  private line(label: string | undefined, text: string): string {
    return `- ${label === undefined || label === "" ? "" : `**${label}**${this.words.colon}`}${text}`;
  }

  private evidence({ source, href, asOf }: FloeEvidence): string {
    const name =
      source !== undefined && href !== undefined ? `[${source}](${href})` : (source ?? href);
    const parts = [name === undefined ? undefined : `${this.words.source}${name}`, asOf];
    return parts.filter((part) => part !== undefined).join(this.words.join);
  }

  private stat(props: FloePropsMap["Stat"]): string {
    const { label, value, from, note } = props;
    const notes: string[] = [];
    if (from !== undefined && typeof value === "number") {
      notes.push(
        this.words.was(this.figure(from, props)),
        formatChange(from, value, props, this.lang).text,
      );
    }
    if (note !== undefined) notes.push(note);
    const evidence = this.evidence(props);
    if (evidence !== "") notes.push(evidence);
    const after = notes.length === 0 ? "" : this.words.note(notes.join(this.words.join));
    return this.line(label, `${this.figure(value, props)}${after}`);
  }

  private status(status: "done" | "now" | "todo" | undefined): string {
    const word = status === undefined ? "" : this.words.status[status];
    return word === "" ? "" : this.words.note(word);
  }

  private steps(node: FloeElement, inForm: boolean): string {
    let n = 0;
    const parts = node.children.map((child) => {
      if (child.kind === "markdown") return markdownOf(child, this.scope, this.lang);
      if (child.name !== "Step") return this.element(child, inForm);
      const text = this.step(child, `${n + 1}. `, inForm);
      if (text !== "") n++;
      return text;
    });
    return parts.filter((part) => part !== "").join("\n");
  }

  private step(node: FloeElement, marker: string, inForm: boolean): string {
    const { props, hidden } = resolveProps(node as FloeElement<"Step">, this.scope, this.lang);
    if (hidden || props === null) return "";
    const body = this.blocks(node.children, inForm);
    const state = this.status(props.status);
    if (props.title !== undefined) return item(marker, `**${props.title}**${state}`, body);
    const [first = "", ...rest] = body.split("\n");
    return item(marker, first + state, rest.join("\n"), "\n");
  }

  private chart(props: FloeChartProps): string {
    const { title, x, series, labels, xLabel, yLabel } = props;
    const only = series.length === 1;
    const heads = series.map(({ name }) =>
      name !== "" && name !== title ? name : only ? (yLabel ?? this.words.value) : name,
    );
    const step = Math.max(1, (x.length - 1) / (MAX_ROWS - 1));
    const rows =
      x.length <= MAX_ROWS
        ? x.map((_, i) => i)
        : Array.from({ length: MAX_ROWS }, (_, i) => Math.round(i * step));
    const table = tableOf(
      [...(labels !== undefined ? [""] : []), xLabel ?? "", ...heads],
      rows.map((i) => [
        ...(labels !== undefined ? [labels[i] ?? ""] : []),
        // Years and indexes are names here, not amounts: no thousands separator.
        String(x[i]),
        ...series.map(({ values }) => this.figure(values[i] ?? null, props)),
      ]),
    );
    const thinned = rows.length < x.length ? this.words.rows(rows.length, x.length) : "";
    return paragraphs(bold(title), table, thinned, this.evidence(props));
  }

  private control(node: FloeElement, inForm: boolean): string {
    const [field] = fieldsIn([node], this.scope);
    if (field === undefined) return this.titleOf(node);
    const { props } = resolveProps(node as FloeElement<"Choice">, this.scope, this.lang);
    const { label } = field.props;
    if (node.name === "Choice" && props?.send) {
      const options = props.options.map(
        ({ label: name, description }, i) =>
          `${i + 1}. ${name}${description === undefined ? "" : `${this.words.colon}${description}`}`,
      );
      return paragraphs(
        bold(label),
        options.join("\n"),
        props.multiple ? this.words.pickMany : this.words.pickOne,
      );
    }
    const value = this.scope.get(field.props.bind);
    const look: FloeFigure =
      field.name === "Slider" ? (props as unknown as FloePropsMap["Slider"]) : {};
    const answer =
      typeof value === "number" && field.options === undefined
        ? this.figure(value, look)
        : answerText(field, value, this.lang);
    const notes = this.range(field, node, look);
    if (inForm && field.props.required) notes.push(this.words.required);
    if (field.props.hint !== undefined) notes.push(field.props.hint);
    const after = notes.length === 0 ? "" : this.words.note(notes.join(this.words.join));
    return this.line(label, `${answer === "" ? UNKNOWN : answer}${after}`);
  }

  private range(field: FloeField, node: FloeElement, look: FloeFigure): string[] {
    if (field.options !== undefined) return [field.options.map(({ label }) => label).join(" / ")];
    if (field.name !== "Slider") return [];
    const { props } = resolveProps(node as FloeElement<"Slider">, this.scope, this.lang);
    return props === null
      ? []
      : [`${this.figure(props.min, look)}–${this.figure(props.max, look)}`];
  }

  private evolution(props: FloeEvolutionProps): string {
    const { words } = this;
    const { scores, trials, better, task, check, causes, lesson, untested } = props;
    const versions = evolutionVersions(props, this.lang);
    // The version the change is measured to; the first when no other is in use.
    const last = props.best ?? versions.length - 1;
    // A run that kept its version had reviewers and no judges.
    const kept = props.outcome === "kept";
    // Good already and measured in situations: what was wrong in it is put right, the rest is left.
    const good = kept && props.situations === true;
    // Only a row marked as measured is: with none, one line over the table says that every point is
    // an opinion; with some, each other criterion says that people scored it.
    const tested =
      trials !== undefined ||
      scores.some((score) => score.measured && (props.situations || !score.total));
    // The trials stand under the total, counted like a score.
    const totals = scores.filter(({ total }) => total);
    const noted = (score: FloeEvolutionScore) => ({
      ...score,
      ...(props.situations ? { name: words.situations } : {}),
      note:
        !tested || score.total
          ? ""
          : words.note(score.measured ? words.measured : words.judged(kept)),
    });
    const rows = [
      ...totals.map(noted),
      ...(trials === undefined
        ? []
        : [
            {
              name: words.trials,
              max: trials.total,
              values: trials.passed,
              total: false,
              unverified: false,
              note: "",
            },
          ]),
      ...scores.filter(({ total }) => !total).map(noted),
    ];
    const table =
      rows.length === 0 || versions.length === 0
        ? ""
        : tableOf(
            [
              words.criterion,
              ...versions.map(({ name, rejected }) =>
                rejected ? name + words.note(words.notAdopted) : name,
              ),
              ...(last > 0 ? [words.change] : []),
            ],
            rows.map(({ name, max, values, total, unverified, note }) => {
              const [first, final] = [values[0] ?? null, values[last] ?? null];
              const change =
                first === null || final === null
                  ? UNKNOWN
                  : formatChange(first, final, {}, this.lang).text;
              return [
                (total ? `**${name}**` : name) +
                  note +
                  (unverified ? words.note(words.unverified) : ""),
                ...versions.map(
                  (_, i) => `${this.figure(values[i] ?? null, {})} / ${this.figure(max, {})}`,
                ),
                ...(last > 0 ? [change] : []),
              ];
            }),
          );
    const gains =
      better.length === 0
        ? ""
        : `${good ? words.corrected : words.better}${words.colon.trimEnd()}\n\n${better
            .map(({ what, before, after }) => `- ${what}${words.colon}${before} → ${after}`)
            .join("\n")}`;
    const turnedDown = versions.flatMap(({ name, reason }) =>
      reason === undefined ? [] : [`- ${name}${words.colon}${reason}`],
    );
    const reasons =
      turnedDown.length === 0
        ? ""
        : `${words.reasons}${words.colon.trimEnd()}\n\n${turnedDown.join("\n")}`;
    const result = evolutionCheckResult(props);
    const checked =
      check === undefined || (check.from === undefined && check.to === undefined)
        ? ""
        : `${words.check[check.kind]}${check.name === undefined ? "" : words.note(check.name)}${words.colon}${this.figure(check.from ?? null, {})} → ${this.figure(check.to ?? null, {})} / ${this.figure(check.max, {})}${result === undefined ? "" : words.note(words.checked[check.kind][result])}`;
    const why =
      causes.length === 0
        ? ""
        : `${good ? words.stillOpen : props.situations ? words.notHandled : words.causes}${words.colon.trimEnd()}\n\n${causes.map((cause) => `- ${cause}`).join("\n")}`;
    const saved =
      lesson === undefined
        ? ""
        : `${lesson.kind === "skill" ? words.skill : words.agentsMd}${lesson.name === undefined ? "" : ` \`${lesson.name}\``}${lesson.summary === undefined ? "" : `${words.colon}${lesson.summary}`}`;
    return paragraphs(
      bold(evolutionSentence(props, this.lang)),
      task === undefined ? "" : words.task(task),
      gains,
      table === "" || scores.length === 0 || tested ? "" : words.allOpinion(kept),
      table,
      table !== "" && judgedBlind(props) ? words.blind : "",
      reasons,
      checked,
      why,
      saved,
      untested === undefined ? "" : words.untested(untested),
    );
  }
}

const bold = (text: string | undefined): string | undefined =>
  text === undefined || text === "" ? undefined : `**${text}**`;

const paragraphs = (...parts: readonly (string | undefined)[]): string =>
  parts.filter((part) => part !== undefined && part.trim() !== "").join("\n\n");

/** A list item with its body indented under it. */
function item(marker: string, head: string, body: string, gap = "\n\n"): string {
  const indent = " ".repeat(marker.length);
  if (body.trim() === "") return `${marker}${head}`;
  const rest = body
    .split("\n")
    .map((line) => (line === "" ? "" : indent + line))
    .join("\n");
  return head === "" ? marker + rest.trimStart() : `${marker}${head}${gap}${rest}`;
}

function tableOf(head: readonly string[], rows: readonly (readonly string[])[]): string {
  const line = (cells: readonly string[]): string =>
    `| ${cells.map((cell) => cell.replaceAll("|", "\\|").replace(/\s*\n\s*/g, " ")).join(" | ")} |`;
  return [line(head), `| ${head.map(() => "---").join(" | ")} |`, ...rows.map(line)].join("\n");
}
