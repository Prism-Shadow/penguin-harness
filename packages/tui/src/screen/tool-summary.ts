import { isDiffContent } from "./diff.js";
import { sanitizeSingleLine } from "./sanitize.js";
import {
  MAX_STORED_TOOL_LINE_CHARS,
  sanitizeAndRedactLines,
  sanitizeAndRedactSingleLine,
} from "./tool-redact.js";
import type { ScreenLocale, ToolTranscriptItem } from "./types.js";

export interface BoundedToolOutput {
  readonly lines: readonly string[];
  readonly totalLines: number;
  readonly droppedMiddle: number;
  readonly headCount: number;
}
export interface ToolHeaderParts {
  readonly primary: string;
  readonly secondary?: string;
  readonly command?: string;
}
export interface CollapsedToolRow {
  readonly text: string;
  readonly tone: "dim" | "plain" | "danger" | "diff";
}
export interface CollapsedToolSummary {
  readonly failed: boolean;
  readonly diffMode: boolean;
  readonly rows: readonly CollapsedToolRow[];
  readonly hiddenLines: number;
}

const EXIT_MARKER_RE = /^\[(?:exit code: (?:-?[1-9]\d*|unknown)|terminated by signal [^\s\]]+)\]$/;
const ERROR_RE = /\b\w*Error\b|\berror\s+TS\d+|(?:^|[\s:])(?:error|fatal|panic)\s*:/i;
const NOISE_RE = /^>\s+\S|^\[WARN\]\s+Issue while reading\b|^RUN\s+v\d+\.\d+|^[=\-*\u2500]{4,}$/i;
const TRUNCATED_RE = /^\[(?:output truncated:|output archived|earlier output dropped:)/;
const TEST_CMD_RE =
  /(?:^|[;&|]\s*)(?:[A-Za-z_]\w*=\S+\s+)*(?:\S*\/)?(?:vitest|jest|pytest|cargo\s+test|go\s+test|(?:pnpm|npm|yarn|bun|npx)\s+(?:[^;&|]*\s)?(?:vitest|jest|test(?::\S+)?|t))(?:\s|$)/i;
const TEST_FILES_RE = /^Test (?:Files|Suites:?)\s+\d+\s+(?:passed|failed|skipped)\b/i;
const TEST_COUNTS_RE =
  /^(?:Tests:?\s+\d+\s+(?:passed|failed|skipped|todo)\b|test result:\s+(?:ok|FAILED)\b|\d+\s+(?:passed|failed)(?:,\s*\d+\s+(?:passed|failed|skipped|warnings?))*\s+in\s+\d)/i;
const GREP_LINE_RE = /^([^\s:][^:]*):(\d+)(?::\d+)?:/;
const GREP_COUNT_RE = /^([^\s:][^:]*):(\d+)$/;

const TOOL_VERBS: Readonly<Record<string, readonly [string, string]>> = {
  input_command: ["Input", "输入"],
  read_file: ["Read", "读取"],
  edit_file: ["Edit", "编辑"],
  write_file: ["Write", "写入"],
  run_subagent: ["Subagent", "子 Agent"],
  input_subagent: ["Subagent", "子 Agent"],
};

const compact = (line: string): string => line.trim().replace(/\s{2,}/g, " ");
const isExecTool = (name: string): boolean => name === "exec_command" || name === "input_command";
const isErrorStatus = (s: ToolTranscriptItem["status"]): boolean =>
  s === "error" || s === "denied" || s === "forbidden";

/** Bound retained tool output lines after sanitizing, secret redaction, and per-line length bounding. */
export function boundToolLines(
  rawLines: readonly string[],
  maxStoredLines: number,
  collapseHead: number,
  declaredTotalLines?: number,
  maxLineChars = MAX_STORED_TOOL_LINE_CHARS,
): BoundedToolOutput {
  const raw = sanitizeAndRedactLines(rawLines, maxLineChars);
  const trimmed = raw.at(-1) === "" ? raw.slice(0, -1) : raw;
  const totalLines = Math.max(trimmed.length, declaredTotalLines ?? trimmed.length);
  const cap = Math.max(collapseHead + 2, maxStoredLines);
  const headCount = Math.min(collapseHead, Math.max(1, cap - 1), trimmed.length);
  const lines =
    trimmed.length <= cap
      ? trimmed
      : [...trimmed.slice(0, headCount), ...trimmed.slice(trimmed.length - (cap - headCount))];
  return { lines, totalLines, droppedMiddle: Math.max(0, totalLines - lines.length), headCount };
}

/** Normalize a tool name for case-insensitive classification. */
export function normalizeToolName(name: string): string {
  return sanitizeSingleLine(name).toLowerCase();
}

/** Strip repeated leading `<name>`, `<name> <- `, or `<name>(` prefixes from a tool summary. */
export function stripToolPrefix(name: string, summary: string): string {
  let rest = summary.trim();
  const lower = name.toLowerCase();
  for (let i = 0; i < 3 && rest && lower; i += 1) {
    const lr = rest.toLowerCase();
    if (lr === lower) return "";
    if (lr.startsWith(`${lower} <- `)) rest = rest.slice(name.length + 4).trim();
    else if (lr.startsWith(`${lower} `)) rest = rest.slice(name.length + 1).trim();
    else if (lr.startsWith(`${lower}(`)) rest = rest.slice(name.length).trim();
    else break;
  }
  return rest;
}

/** Format a tool call header into concise sanitized, secret-redacted action text plus optional command. */
export function formatToolHeader(
  item: Pick<ToolTranscriptItem, "name" | "summary">,
  locale: ScreenLocale,
): ToolHeaderParts {
  const rawName = sanitizeSingleLine(item.name);
  const name = rawName.toLowerCase();
  const summary = item.summary
    ? stripToolPrefix(rawName, sanitizeAndRedactSingleLine(item.summary))
    : "";
  const fallback = locale === "zh" ? "运行命令" : "Run command";

  if (name === "exec_command") {
    const idx = summary.indexOf(" ($ ");
    if (idx > 0) {
      const desc = summary.slice(0, idx).trim();
      const tail = summary.slice(idx + 4);
      const command = (tail.endsWith(")") ? tail.slice(0, -1) : tail).trim();
      if (desc && command)
        return desc.toLowerCase() === command.toLowerCase()
          ? { primary: command, command }
          : { primary: desc, secondary: command, command };
    }
    const command = summary.startsWith("$ ") ? summary.slice(2).trim() : summary;
    return command ? { primary: command, command } : { primary: fallback };
  }
  const verb = TOOL_VERBS[name]?.[locale === "zh" ? 1 : 0];
  if (verb) return { primary: summary ? `${verb} ${summary}` : verb };
  if (!summary) return { primary: rawName || fallback };
  return { primary: summary.startsWith("(") ? `${rawName}${summary}` : `${rawName} ${summary}` };
}

function trailingExitMarker(lines: readonly string[]): string | null {
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i]!.trimEnd();
    if (line.trim()) return EXIT_MARKER_RE.test(line) ? line : null;
  }
  return null;
}

function pickFailureLines(lines: readonly string[], exitMarker: string | null): string[] {
  const body = exitMarker && lines.at(-1)?.trimEnd() === exitMarker ? lines.slice(0, -1) : lines;
  const clean = body.map(compact).filter((l) => l && !NOISE_RE.test(l) && !/^at\s+\S/.test(l));
  const errors = clean.filter((l) => ERROR_RE.test(l));
  const raw = exitMarker
    ? [errors[0] ?? clean.at(-1) ?? body.at(-1), exitMarker]
    : errors.length > 0
      ? errors.slice(0, 2)
      : (clean.length > 0 ? clean : lines).slice(-2);
  const seen = new Set<string>();
  for (const s of raw) if (s) seen.add(compact(s));
  return [...seen].filter(Boolean).slice(0, 2);
}

function pickTestLines(nonEmpty: readonly string[]): string[] {
  let files = "";
  for (let i = nonEmpty.length - 1; i >= 0; i -= 1) {
    const line = compact(nonEmpty[i]!);
    if (TEST_COUNTS_RE.test(line)) return [line];
    if (!files && TEST_FILES_RE.test(line)) files = line;
  }
  return files ? [files] : [];
}

function summarizeSearch(cmd: string, nonEmpty: readonly string[], zh: boolean): string | null {
  if (/[|;&]/.test(cmd) || nonEmpty.length <= 2) return null;
  const [, rawBin = "", rest = ""] = /^(?:[A-Za-z_]\w*=\S+\s+)*(\S+)(.*)$/.exec(cmd.trim()) ?? [];
  const bin = rawBin.replace(/^.*\//, "").toLowerCase();
  const args = rest.trim().split(/\s+/).filter(Boolean);
  const isGrep = bin === "rg" || bin === "grep" || (bin === "git" && args[0] === "grep");
  const isFiles =
    ((bin === "find" || bin === "fd") && !args.some((a) => a.startsWith("-exec"))) ||
    (bin === "git" && args[0] === "ls-files") ||
    (isGrep && args.some((a) => /^(-l|--files(?:-with-matches)?|--name-only)$/.test(a)));
  const fmtFiles = (n: number) => (zh ? `${n} 个文件` : `${n} ${n === 1 ? "file" : "files"}`);
  if (isFiles) return fmtFiles(nonEmpty.length);
  if (!isGrep) return null;
  const isCount = args.includes("-c") || args.includes("--count");
  const files = new Set<string>();
  let total = 0;
  for (const line of nonEmpty) {
    const m = (isCount ? GREP_COUNT_RE : GREP_LINE_RE).exec(line.trim());
    if (!m) return null;
    files.add(m[1]!);
    total += isCount ? Number.parseInt(m[2]!, 10) : 1;
  }
  if (total === 0) return null;
  return zh
    ? `${total} 处匹配（${fmtFiles(files.size)}）`
    : `${total} ${total === 1 ? "match" : "matches"} in ${fmtFiles(files.size)}`;
}

function pickDiffLines(retained: readonly string[], pool: readonly string[]): string[] {
  const rem = retained.filter((l) => l.startsWith("-") && !l.startsWith("---"));
  const add = retained.filter((l) => l.startsWith("+") && !l.startsWith("+++"));
  if (rem[0] && add[0]) return [rem[0], add[0]];
  if (add[0] || rem[0]) return (add[0] ? add : rem).slice(0, 2);
  return pool.length <= 2 ? [...pool] : [pool[0]!, pool.at(-1)!];
}

const GREP_CMD_RE = /^(?:[A-Za-z_]\w*=\S+\s+)*(?:\S*\/)?(?:rg|grep|git\s+grep)(?:\s|$)/i;
const FAILED_PHASES = new Set(["failed", "aborted", "denied", "forbidden"]);

function resolveExitAuthority(
  item: Pick<ToolTranscriptItem, "status" | "metrics">,
  toolName: string,
  retained: readonly string[],
  cmd?: string,
) {
  const res = (
    failed: boolean,
    exitMarker: string | null = null,
    stripMarker: string | null = null,
  ) => ({ failed, exitMarker, stripMarker });
  const m = item.metrics;
  if (isErrorStatus(item.status)) {
    return res(true, m === undefined && isExecTool(toolName) ? trailingExitMarker(retained) : null);
  }
  if (m !== undefined) {
    if (FAILED_PHASES.has(m.phase)) return res(true);
    const meta = m.command;
    if (meta && !meta.background) {
      if (meta.signal != null) return res(true, null, `[terminated by signal ${meta.signal}]`);
      if (typeof meta.exitCode === "number" && meta.exitCode !== 0) {
        const neutralExit1 =
          meta.exitCode === 1 &&
          ((m.result?.kind === "search" && m.result.count === 0) ||
            (m.category === "search" && cmd !== undefined && GREP_CMD_RE.test(cmd.trim())));
        return res(!neutralExit1, null, `[exit code: ${meta.exitCode}]`);
      }
    }
    return res(false);
  }
  const exitMarker =
    item.status === "done" && isExecTool(toolName) ? trailingExitMarker(retained) : null;
  return res(exitMarker !== null, exitMarker);
}

/** Summarize a tool call's bounded output into at most 2 collapsed rows. */
export function summarizeToolOutput(
  item: Pick<ToolTranscriptItem, "name" | "summary" | "status" | "isDiff" | "metrics">,
  bounded: BoundedToolOutput,
  locale: ScreenLocale,
  command?: string,
): CollapsedToolSummary {
  const retained = bounded.lines;
  const total = bounded.totalLines;
  const zh = locale === "zh";
  const toolName = sanitizeSingleLine(item.name).toLowerCase();
  const diffMode = isDiffContent(retained, { toolName: item.name, explicit: item.isDiff });
  const cmd =
    toolName === "exec_command" ? (command ?? formatToolHeader(item, locale).command) : undefined;
  const { failed, exitMarker, stripMarker } = resolveExitAuthority(item, toolName, retained, cmd);
  const out = (
    texts: readonly string[],
    tone: CollapsedToolRow["tone"] = "dim",
    isDiff = false,
    hiddenLines = Math.max(0, total - texts.length),
  ): CollapsedToolSummary => ({
    failed,
    diffMode: isDiff,
    rows: texts.map((text) => ({ text, tone })),
    hiddenLines,
  });

  if (retained.length === 0) return out([], "dim", diffMode, total);
  const effective =
    stripMarker && retained.at(-1)?.trimEnd() === stripMarker ? retained.slice(0, -1) : retained;
  const nonEmpty = effective.filter((l) => l.trim());
  const pool = nonEmpty.length > 0 ? nonEmpty : effective;
  const short = total <= 2 && retained.length <= 2;

  if (failed)
    return out(pool.length > 0 ? pickFailureLines(pool, exitMarker) : [], "danger", diffMode);
  if (toolName === "read_file" && item.status === "done") return out([], "dim", diffMode, total);
  if (
    item.metrics?.result?.kind === "search" &&
    item.metrics.result.count === 0 &&
    (nonEmpty.length === 0 || (nonEmpty.length === 1 && nonEmpty[0]!.trim() === "[no output]"))
  ) {
    return out([], "dim", false, 0);
  }
  if (cmd && item.status === "done" && TEST_CMD_RE.test(cmd)) {
    const testLines = pickTestLines(nonEmpty);
    if (testLines.length > 0) return out(testLines, "plain");
  }
  if (short) return out(effective, diffMode ? "diff" : "dim", diffMode);
  if (item.status === "running") return out(pool.slice(-2), diffMode ? "diff" : "dim", diffMode);
  if (cmd && item.metrics?.result?.kind !== "search") {
    const truncated = bounded.droppedMiddle > 0 || retained.some((l) => TRUNCATED_RE.test(l));
    const searchText = !truncated ? summarizeSearch(cmd, nonEmpty, zh) : null;
    if (searchText) return out([searchText], "dim", false, total);
  } else if (cmd && item.metrics?.result?.kind === "search") {
    return out([], "dim", false, total);
  }
  if (diffMode) return out(pickDiffLines(effective, pool), "diff", true);

  const clean = nonEmpty.filter((l) => !NOISE_RE.test(l.trim()));
  const src = clean.length > 0 ? clean : pool;
  return out(src.length <= 2 ? src : [src[0]!, src.at(-1)!]);
}
