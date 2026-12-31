/**
 * Replies that carry ```a2ui blocks, which the app drew up to 0.2.23, as readable Markdown.
 * Conversations on disk keep the blocks as they were written; this module only
 * reads them for display, copy and the text surfaces. COMPAT(1.0.0): delete the file, its
 * test and the calls the compiler then points at.
 */
type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const list = (value: unknown): Fields[] => (Array.isArray(value) ? value.filter(isFields) : []);
const heading = (text: unknown): string[] => (text ? [`**${text}**`, ""] : []);

function chart(spec: Fields): string[] {
  if (isFields(spec.item)) return [...heading(spec.title), metric(spec.item)];
  const series = list(spec.series);
  const unit = (name: unknown, of: unknown) => (of ? `${name ?? ""} (${of})` : `${name ?? ""}`);
  const edges = spec.edges as number[] | undefined;
  const names = (spec.categories ?? edges?.slice(1).map((to, i) => `${edges[i]}–${to}`)) as
    string[] | undefined;
  const rows =
    names?.map((name, i) => [name, ...series.map((s) => (s.values as unknown[])[i])]) ??
    series.flatMap((s, at) =>
      (s.points as unknown[][]).map(([x, y]) => [x, ...series.map((_, i) => (i === at ? y : ""))]),
    );
  const row = (cells: unknown[]) =>
    `| ${cells.map((cell) => `${cell ?? ""}`.replaceAll("|", "\\|")).join(" | ")} |`;
  return [
    ...heading(spec.title),
    row([unit(spec.xLabel, spec.xUnit), ...series.map((s) => unit(s.label, spec.yUnit))]),
    row(["---", ...series.map(() => "---:")]),
    ...rows.map(row),
  ];
}

function metric({ label, prefix = "", value, max, unit, detail }: Fields): string {
  const of = max === undefined ? "" : ` / ${prefix}${max}`;
  return `- ${label}: ${prefix}${value}${of}${unit ? ` ${unit}` : ""}${detail ? ` (${detail})` : ""}`;
}

function step(each: Fields, i: number): string[] {
  const code = each.code === undefined ? [] : [`\`\`\`${each.lang ?? ""}\n${each.code}\n\`\`\``];
  const parts = [each.warning, each.caution, each.text, each.note, ...code].filter(Boolean);
  return parts
    .join("\n\n")
    .split("\n")
    .map((line, at) => {
      const mark = `${i + 1}. `;
      return line === "" ? "" : (at === 0 ? mark : " ".repeat(mark.length)) + line;
    });
}

/** How it was to look, and what only made sense live. */
const LOOK = new Set(["type", "id", "style", "hourCycle", "history", "doneLabel"]);
const words = (name: string) => name.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);

/** Weather, clocks, countdowns, a machine's load: every value with its name. */
function facts(spec: Fields): string[] {
  const { title = spec.place ?? spec.label ?? spec.host, ...all } = spec;
  const told = (value: Fields) =>
    Object.entries(value).filter(([k, v]) => !LOOK.has(k) && v !== title && typeof v !== "boolean");
  const inline = (value: unknown): string =>
    isFields(value)
      ? told(value)
          .map(([k, v]) => (typeof v === "string" ? v : `${words(k)} ${inline(v)}`))
          .join(", ")
      : `${value}`;
  return [
    ...heading(title),
    ...told(all).flatMap(([name, value]) =>
      list(value).length > 0
        ? [`- ${words(name)}:`, ...list(value).map((each) => `  - ${inline(each)}`)]
        : [`- ${words(name)}: ${inline(value)}`],
    ),
  ];
}

const BLOCKS: Record<string, (spec: Fields) => string[]> = {
  choice: (spec) => [
    ...heading(spec.question),
    ...list(spec.options).map((o) => `- ${o.label}${o.description ? `: ${o.description}` : ""}`),
  ],
  form: (spec) => [
    ...heading(spec.title),
    ...list(spec.fields).map((field) => {
      const options = list(field.options).map((o) => o.label);
      const asks = options.length > 0 ? options.join(" / ") : (field.default ?? field.placeholder);
      return `- ${field.label}${asks === undefined ? "" : `: ${asks}`}`;
    }),
  ],
  steps: (spec) => [...heading(spec.title), ...list(spec.steps).flatMap(step)],
  callout: (spec) =>
    [...heading(spec.title), ...`${spec.text}`.split("\n")].map((line) => `> ${line}`),
  metrics: (spec) => [...heading(spec.title), ...list(spec.items).map(metric)],
  chart,
};

/** A block's text, or null when it cannot be read. */
function read(body: string): string[] | null {
  try {
    const spec: unknown = JSON.parse(body);
    if (!isFields(spec) || typeof spec.type !== "string") return null;
    return (BLOCKS[spec.type] ?? facts)(spec);
  } catch {
    return null;
  }
}

/** The end of an arriving text that may turn out to open a block. */
const OPENING = /(^|\n)[ \t]*(?:`{1,2}|~{1,2}|(?:`{3,}|~{3,})[ \t]*(?:a|a2|a2u)?)?$/;

/**
 * The reply with every block as text. A block that cannot be read stays as it stands. With `done`
 * false more of the reply is to come, and what may be the start of a block is held back.
 */
export function a2uiAsText(source: string, done = true): string {
  const text = done ? source : source.replace(OPENING, "$1");
  if (!text.includes("a2ui")) return text;
  const out: string[] = [];
  let open: { at: number; indent: string; run: string; ours: boolean } | null = null;
  let converted = false;
  for (const line of text.split("\n")) {
    if (converted && line.trim() !== "") out.push("");
    converted = false;
    out.push(line);
    const [, indent = "", run = "", info = ""] = /^(\s*)(`{3,}|~{3,})(.*)$/.exec(line) ?? [];
    if (run === "") continue;
    if (open === null) {
      if (run.startsWith("`") && info.includes("`")) continue;
      open = { at: out.length - 1, indent, run, ours: /^\s*a2ui\b/i.test(info) };
    } else if (info.trim() === "" && run.startsWith(open.run)) {
      const block = open.ours ? read(out.slice(open.at + 1, -1).join("\n")) : null;
      if (block !== null) {
        out.length = open.at;
        if (out.at(-1)?.trim()) out.push("");
        for (const each of block) out.push(each === "" ? "" : open.indent + each);
        converted = true;
      }
      open = null;
    }
  }
  if (open?.ours && !done) out.splice(open.at, out.length, "");
  return out.join("\n");
}
