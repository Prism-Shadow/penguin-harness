/**
 * Findings as the few lines an Agent reads beside its compiler's output: one line per rule, the
 * worst first, each ending with something to copy. The whole costs about as much as one screen
 * of code, however much is wrong.
 */
import { ruleOf } from "./rules/index.js";
import type { Finding, ScanResult, Skipped, Surface } from "./types.js";

export interface FormatOptions {
  /** Most lines, the one that counts what was left out included. */
  readonly lines?: number;
  /** Most characters of all lines together; 1800 is about 600 tokens. */
  readonly characters?: number;
  /** The command that applies the mechanical fixes, named on a line it settles whole. */
  readonly fix?: string;
  /** The command that lists every place, named when the message leaves some out. */
  readonly all?: string;
}

const COMMENTS: Readonly<Record<Finding["comment"], string>> = {
  code: "`/* ui-allow <rule>: <reason> */`",
  html: "`<!-- ui-allow <rule>: <reason> -->`",
  jsx: "`{/* ui-allow <rule>: <reason> */}`",
};
/** Why a file was not read, as a person is told. */
export const NOT_READ: Readonly<Record<Skipped["why"], string>> = {
  library: "a library",
  picture: "a page to be photographed",
  encoding: "not UTF-8 text",
  depth: "nested too deep",
};

const PLACES = { code: "in code", html: "in HTML", jsx: "between tags" } as const;

/** How a false alarm is set aside, in the comments these places take: the last line of a message. */
function exception(findings: readonly Finding[], all: string | undefined): string {
  const kinds = (["code", "jsx", "html"] as const).filter((k) =>
    findings.some((f) => f.comment === k),
  );
  const forms = kinds.map((k) => (kinds.length > 1 ? `${COMMENTS[k]} ${PLACES[k]}` : COMMENTS[k]));
  const every = all === undefined ? "" : ` Every place: \`${all}\``;
  return `A false alarm? Say why on the line above: ${forms.join(", ")}.${every}`;
}

interface Detail {
  readonly files: number;
  readonly places: number;
  readonly pairs: number;
}

/** From the fullest line to the shortest that still says where and what to write. */
const DETAILS: readonly Detail[] = [
  { files: 3, places: 6, pairs: 3 },
  { files: 2, places: 4, pairs: 2 },
  { files: 2, places: 2, pairs: 1 },
  { files: 1, places: 2, pairs: 1 },
];

export function formatFindings(result: ScanResult, options: FormatOptions = {}): string[] {
  const { lines: most = 12, characters = 1800, fix, all } = options;
  const small = new Set(
    result.findings.filter((f) => f.rule === "small-text").map((f) => `${f.path}:${f.at}`),
  );
  const byRule = new Map<string, Finding[]>();
  for (const finding of result.findings) {
    // The same number is both too small and in px: raising it in rem settles both.
    if (finding.rule === "px-text" && small.has(`${finding.path}:${finding.at}`)) continue;
    const key = `${finding.rule} ${finding.says ?? ""}`;
    const group = byRule.get(key);
    if (group === undefined) byRule.set(key, [finding]);
    else group.push(finding);
  }
  const groups = [...byRule.values()];
  if (groups.length === 0) return [];

  for (let shown = Math.min(groups.length, most - 1); shown > 0; shown--) {
    const left = groups.slice(shown);
    if (left.length > 0 && shown + 2 > most) continue;
    const rest: string[] = [];
    if (left.length > 0)
      rest.unshift(`Also: ${left.map((g) => `${g[0]!.rule} ×${g.length}`).join(", ")}.`);
    for (const detail of DETAILS) {
      const said = groups.slice(0, shown).map((g) => line(g, result.surface, detail, fix));
      const partial =
        left.length > 0 || said.some((l) => / \+\d+( file|,| —)|, …|\d more like this/.test(l));
      const lines = [
        ...said,
        ...rest,
        exception(groups.slice(0, shown).flat(), partial ? all : undefined),
      ];
      if (lines.reduce((sum, l) => sum + l.length + 1, 0) <= characters) return lines;
    }
  }
  return [line(groups[0]!, result.surface, DETAILS[DETAILS.length - 1]!, fix).slice(0, characters)];
}

/** One finding on a line of its own: `ui/style.css:12:3 px-text: 13px → 0.8125rem`. */
export const formatPlace = ({
  path,
  line: at,
  column,
  rule,
  found,
  write,
  todo,
}: Finding): string =>
  `${path}:${at}:${column} ${rule}: ${found}${write ? ` → ${write}` : todo ? ` → ${todo}` : ""}`;

function line(
  findings: readonly Finding[],
  surface: Surface,
  detail: Detail,
  fix: string | undefined,
): string {
  const rule = ruleOf(findings[0]!.rule)!;
  const count = findings.length > 1 ? ` ×${findings.length}` : "";
  const advice = rule.level === "advice" ? " (advice)" : "";
  // Changes that need no judgement are one command, not one edit each.
  const mechanical =
    fix !== undefined && findings.every((f) => f.edits !== undefined && f.edits.length > 0);
  const write = pairs(findings, mechanical ? 2 : detail.pairs);
  const ask = todos(findings, detail.pairs > 2 ? 2 : 1);
  const how = mechanical
    ? `Run \`${fix}\`: ${write}`
    : write === "" && ask === ""
      ? `Write ${rule.instead[surface]!}`
      : [write && `Write ${write}`, ask].filter(Boolean).join(". ");
  return `${places(findings, detail)} — ${findings[0]!.says ?? rule.says} [${rule.id}${count}]${advice}. ${how}`;
}

/** `ui/style.css:15,43 +4, ui/app.js:12 +1 file`. */
function places(findings: readonly Finding[], { files, places: most }: Detail): string {
  const byFile = new Map<string, number[]>();
  for (const { path, line: at } of findings) {
    const lines = byFile.get(path) ?? [];
    if (!lines.includes(at)) lines.push(at);
    byFile.set(path, lines);
  }
  const all = [...byFile];
  const shown = all.slice(0, files).map(([path, lines]) => {
    const more = lines.length > most ? ` +${lines.length - most}` : "";
    return `${path}:${lines.slice(0, most).join(",")}${more}`;
  });
  const more = all.length - files;
  return shown.join(", ") + (more > 0 ? ` +${more} file${more > 1 ? "s" : ""}` : "");
}

/** `0.8125rem for 13px, 0.75rem for 11px`: what to write, wherever a place knows. */
function pairs(findings: readonly Finding[], most: number): string {
  if (findings.some((f) => f.write === undefined && f.todo === undefined)) return "";
  const distinct = new Map<string, string>();
  for (const f of findings)
    if (f.write !== undefined && !distinct.has(f.found)) distinct.set(f.found, f.write);
  const all = [...distinct].map(([found, write]) => `\`${write}\` for \`${found}\``);
  return all.slice(0, most).join(", ") + (all.length > most ? ", …" : "");
}

/** `For color: #fff, check the background …`: what to do where nothing can be copied. */
function todos(findings: readonly Finding[], most: number): string {
  const distinct = new Map<string, Set<string>>();
  for (const { found, todo } of findings) {
    if (todo === undefined) continue;
    const same = distinct.get(todo);
    if (same === undefined) distinct.set(todo, new Set([found]));
    else same.add(found);
  }
  const all = [...distinct].map(([todo, found]) => {
    const [first, ...more] = found;
    return `For \`${first}\`${more.length > 0 ? ` +${more.length}` : ""}, ${todo}`;
  });
  const left = all.length - most;
  return all.slice(0, most).join(". ") + (left > 0 ? `. ${left} more like this` : "");
}
