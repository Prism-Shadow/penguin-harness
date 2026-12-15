import { isDiffContent } from "./diff.js";
import { sanitizeMultiline, sanitizeSingleLine } from "./sanitize.js";
import {
  boundLineLength,
  MAX_RAW_TOOL_LINE_CHARS,
  MAX_STORED_TOOL_LINE_CHARS,
  MAX_TOOL_HEADER_CHARS,
  redactSanitizedLine,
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

const MAX_COMMAND_PREVIEW_LINES = 5;
const COMMAND_TOOLS = new Set(["exec_command", "bash", "shell", "run_command"]);
const EXIT_MARKER_RE = /^\[(?:exit code: (?:-?[1-9]\d*|unknown)|terminated by signal [^\s\]]+)\]$/;
const ERROR_RE = /\b\w*Error\b|\berror\s+TS\d+|(?:^|[\s:])(?:error|fatal|panic)\s*:/i;
const NOISE_RE = /^>\s+\S|^\[WARN\]\s+Issue while reading\b|^RUN\s+v\d+\.\d+|^[=\-*\u2500]{4,}$/i;

const TOOL_VERBS: Readonly<Record<string, readonly [string, string]>> = {
  input_command: ["Input", "输入"],
  read_file: ["Read", "读取"],
  edit_file: ["Edit", "编辑"],
  write_file: ["Write", "写入"],
  run_subagent: ["Subagent", "子 Agent"],
  input_subagent: ["Subagent", "子 Agent"],
};

const compact = (line: string): string => line.trim().replace(/\s{2,}/g, " ");
const isCommandTool = (name: string): boolean => COMMAND_TOOLS.has(name);
const isExecTool = (name: string): boolean => isCommandTool(name) || name === "input_command";
const isErrorStatus = (s: ToolTranscriptItem["status"]): boolean =>
  s === "error" || s === "denied" || s === "forbidden";
const stripLeadingPrompt = (text: string): string => text.replace(/^\$(?:\s+|$)/, "").trim();

/** Bound retained tool output lines after sanitizing, secret redaction, and per-line length bounding. */
export function boundToolLines(
  rawLines: readonly string[],
  maxStoredLines: number,
  collapseHead: number,
  declaredTotalLines?: number,
  maxLineChars = MAX_STORED_TOOL_LINE_CHARS,
  declaredHeadLines?: number,
): BoundedToolOutput {
  const raw = sanitizeAndRedactLines(rawLines, maxLineChars);
  const trimmed = raw.at(-1) === "" ? raw.slice(0, -1) : raw;
  const totalLines = Math.max(trimmed.length, declaredTotalLines ?? trimmed.length);
  const cap = Math.max(collapseHead + 2, maxStoredLines);
  const upstreamHead =
    declaredHeadLines !== undefined && Number.isFinite(declaredHeadLines)
      ? Math.min(trimmed.length, Math.max(0, Math.trunc(declaredHeadLines)))
      : undefined;
  const defaultHead = Math.min(Math.max(0, collapseHead), Math.max(1, cap - 1), trimmed.length);
  const headCount =
    trimmed.length > cap
      ? upstreamHead !== undefined
        ? Math.min(defaultHead, upstreamHead)
        : defaultHead
      : totalLines > trimmed.length
        ? (upstreamHead ?? (trimmed.length > 1 && collapseHead > 0 ? 1 : 0))
        : defaultHead;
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

const DIRECT_PROMPT_RE = /^\$(?:\s+|$)/;
const LEADING_PROMPT_RE = /^\$(?:\s|$)/;

function sliceSafeRaw(text: string): string {
  if (text.length <= MAX_RAW_TOOL_LINE_CHARS) return text;
  let end = MAX_RAW_TOOL_LINE_CHARS;
  const hi = text.charCodeAt(end - 1);
  const lo = text.charCodeAt(end);
  if (hi >= 0xd800 && hi <= 0xdbff && lo >= 0xdc00 && lo <= 0xdfff) end -= 1;
  return text.slice(0, end);
}

function sanitizeAndRedactCommand(text: string): string {
  if (text.length === 0) return "";
  // Preserve internal/quoted spaces while stripping escapes/controls, flattening newlines, and redacting secrets.
  const single = sanitizeMultiline(sliceSafeRaw(text)).replace(/\n+/g, " ").trim();
  if (single.length === 0) return "";
  return boundLineLength(redactSanitizedLine(single), MAX_TOOL_HEADER_CHARS);
}

/** Strip repeated leading `<name>`, `<name> <- `, or `<name>(` prefixes from a tool summary. */
export function stripToolPrefix(name: string, summary: string): string {
  let rest = summary.trim();
  const lower = name.toLowerCase();
  const cmdTool = isCommandTool(lower);
  for (let i = 0; i < 3 && rest && lower; i += 1) {
    const lr = rest.toLowerCase();
    if (lr === lower) return "";
    if (lr.startsWith(`${lower} <- `)) rest = rest.slice(name.length + 4).trim();
    else if (lr === `${lower} <-`) return "";
    else if (lr.startsWith(`${lower} `)) {
      const after = rest.slice(name.length + 1).trimStart();
      if (after === "<-") return "";
      if (after.startsWith("<- ")) rest = after.slice(3).trim();
      else if (!cmdTool || LEADING_PROMPT_RE.test(after)) rest = after.trim();
      else break;
    } else if (!cmdTool && lr.startsWith(`${lower}(`)) {
      rest = rest.slice(name.length).trim();
    } else {
      break;
    }
  }
  return rest;
}

/** Format a tool call header into concise sanitized, secret-redacted action text plus optional command. */
export function formatToolHeader(
  item: Pick<ToolTranscriptItem, "name" | "summary" | "command" | "description">,
  locale: ScreenLocale,
): ToolHeaderParts {
  const rawName = sanitizeSingleLine(item.name);
  const name = rawName.toLowerCase();
  const fallback = locale === "zh" ? "运行命令" : "Run command";

  if (isCommandTool(name)) {
    const hasStructured = item.command !== undefined || item.description !== undefined;
    if (hasStructured) {
      const command = item.command ? sanitizeAndRedactCommand(item.command) : "";
      const desc = item.description ? sanitizeAndRedactSingleLine(item.description) : "";
      if (desc && command) {
        return desc.toLowerCase() === command.toLowerCase()
          ? { primary: command, command }
          : { primary: desc, secondary: command, command };
      }
      if (command) return { primary: command, command };
      if (desc) return { primary: desc };
      return { primary: fallback };
    }

    const summary = item.summary
      ? stripToolPrefix(rawName, sanitizeAndRedactCommand(item.summary))
      : "";
    if (!summary) return { primary: fallback };

    // Direct `$ ` prompt summaries represent an explicit command and must not be split on ` ($ `.
    if (DIRECT_PROMPT_RE.test(summary)) {
      const command = stripLeadingPrompt(summary);
      return command ? { primary: command, command } : { primary: fallback };
    }

    const idx = summary.indexOf(" ($ ");
    if (idx > 0) {
      const desc = summary.slice(0, idx).replace(/\s+/g, " ").trim();
      const tail = summary.slice(idx + 4);
      const rawCmd = (tail.endsWith(")") ? tail.slice(0, -1) : tail).trim();
      const command = stripLeadingPrompt(rawCmd);
      if (desc && command)
        return desc.toLowerCase() === command.toLowerCase()
          ? { primary: command, command }
          : { primary: desc, secondary: command, command };
      if (desc) return { primary: desc };
      return command ? { primary: command, command } : { primary: fallback };
    }
    if (summary.endsWith(" ($)")) {
      const desc = summary.slice(0, -4).replace(/\s+/g, " ").trim();
      return { primary: desc || fallback };
    }
    const command = stripLeadingPrompt(summary);
    return command ? { primary: command, command } : { primary: fallback };
  }
  const summary = item.summary
    ? stripToolPrefix(rawName, sanitizeAndRedactSingleLine(item.summary))
    : "";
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

function trimLeadingBlankLines(lines: readonly string[]): readonly string[] {
  let start = 0;
  while (start < lines.length && !lines[start]!.trim()) start += 1;
  return start === 0 ? lines : lines.slice(start);
}

function trimTrailingBlankLines(lines: readonly string[]): readonly string[] {
  let end = lines.length;
  while (end > 0 && !lines[end - 1]!.trim()) end -= 1;
  return end === lines.length ? lines : lines.slice(0, end);
}

function countLeadingBlankLines(lines: readonly string[]): number {
  let count = 0;
  while (count < lines.length && !lines[count]!.trim()) count += 1;
  return count;
}

function countTrailingBlankLines(lines: readonly string[]): number {
  let count = 0;
  while (count < lines.length && !lines[lines.length - 1 - count]!.trim()) count += 1;
  return count;
}

function stripTrailingMarker(
  lines: readonly string[],
  marker: string | null,
  minIndex: number,
): { readonly lines: readonly string[]; readonly strippedCount: number } {
  if (!marker) return { lines, strippedCount: 0 };
  let idx = lines.length - 1;
  while (idx >= minIndex && !lines[idx]!.trim()) idx -= 1;
  if (idx >= minIndex && lines[idx]!.trimEnd() === marker) {
    return {
      lines:
        idx === lines.length - 1
          ? lines.slice(0, idx)
          : [...lines.slice(0, idx), ...lines.slice(idx + 1)],
      strippedCount: 1,
    };
  }
  return { lines, strippedCount: 0 };
}

function countOuterPadding(effective: readonly string[], bounded: BoundedToolOutput): number {
  if (bounded.droppedMiddle === 0) {
    return effective.length - trimTrailingBlankLines(trimLeadingBlankLines(effective)).length;
  }
  const headLen = Math.min(bounded.headCount, effective.length);
  return (
    countLeadingBlankLines(effective.slice(0, headLen)) +
    countTrailingBlankLines(effective.slice(headLen))
  );
}

function pickCommandPreview(
  effective: readonly string[],
  bounded: BoundedToolOutput,
  strippedCount: number,
): { readonly rows: readonly string[]; readonly hiddenLines: number } {
  if (bounded.droppedMiddle === 0) {
    const trimmed = trimTrailingBlankLines(trimLeadingBlankLines(effective));
    const removedPadding = effective.length - trimmed.length;
    const totalContent = Math.max(0, bounded.totalLines - strippedCount - removedPadding);
    const rows = trimLeadingBlankLines(trimmed.slice(-MAX_COMMAND_PREVIEW_LINES));
    return { rows, hiddenLines: Math.max(0, totalContent - rows.length) };
  }
  const headLen = Math.max(0, Math.min(bounded.headCount, effective.length));
  const headPart = effective.slice(0, headLen);
  const leadingPadding = countLeadingBlankLines(headPart);
  const tailPart = effective.slice(headLen);
  const tailTrimmed = trimTrailingBlankLines(tailPart);
  const trailingPadding = tailPart.length - tailTrimmed.length;
  const totalContent = Math.max(
    0,
    bounded.totalLines - strippedCount - leadingPadding - trailingPadding,
  );
  const tailRows = trimLeadingBlankLines(tailTrimmed.slice(-MAX_COMMAND_PREVIEW_LINES));
  const rows =
    tailRows.length > 0
      ? tailRows
      : trimLeadingBlankLines(
          trimTrailingBlankLines(headPart.slice(leadingPadding)).slice(-MAX_COMMAND_PREVIEW_LINES),
        );
  return { rows, hiddenLines: Math.max(0, totalContent - rows.length) };
}

function pickDiffLines(retained: readonly string[], pool: readonly string[]): string[] {
  const rem = retained.filter((l) => l.startsWith("-") && !l.startsWith("---"));
  const add = retained.filter((l) => l.startsWith("+") && !l.startsWith("+++"));
  if (rem[0] && add[0]) return [rem[0], add[0]];
  if (add[0] || rem[0]) return (add[0] ? add : rem).slice(0, 2);
  return pool.length <= 2 ? [...pool] : [pool[0]!, pool.at(-1)!];
}

const FAILED_PHASES = new Set(["failed", "aborted", "denied", "forbidden"]);

function structuredExitMarker(m: ToolTranscriptItem["metrics"]): string | null {
  const meta = m?.command;
  if (!meta || meta.background) return null;
  if (meta.signal != null) return `[terminated by signal ${meta.signal}]`;
  if (typeof meta.exitCode === "number" && meta.exitCode !== 0) {
    return `[exit code: ${meta.exitCode}]`;
  }
  return null;
}

function resolveExitAuthority(
  item: Pick<ToolTranscriptItem, "status" | "metrics">,
  toolName: string,
  retained: readonly string[],
) {
  const res = (
    failed: boolean,
    exitMarker: string | null = null,
    stripMarker: string | null = null,
  ) => ({ failed, exitMarker, stripMarker });
  const m = item.metrics;
  const structuredMarker = structuredExitMarker(m);
  if (isErrorStatus(item.status)) {
    return res(
      true,
      m === undefined && isExecTool(toolName) ? trailingExitMarker(retained) : null,
      structuredMarker,
    );
  }
  if (m !== undefined) {
    if (FAILED_PHASES.has(m.phase)) return res(true, null, structuredMarker);
    const meta = m.command;
    if (meta && !meta.background) {
      if (meta.signal != null) return res(true, null, structuredMarker);
      if (typeof meta.exitCode === "number" && meta.exitCode !== 0) {
        const neutralExit1 =
          meta.exitCode === 1 && m.result?.kind === "search" && m.result.count === 0;
        return res(!neutralExit1, null, structuredMarker);
      }
    }
    return res(false);
  }
  const exitMarker =
    item.status === "done" && isExecTool(toolName) ? trailingExitMarker(retained) : null;
  return res(exitMarker !== null, exitMarker);
}

/** Summarize a tool call's bounded output into collapsed preview rows. */
export function summarizeToolOutput(
  item: Pick<ToolTranscriptItem, "name" | "summary" | "status" | "isDiff" | "metrics">,
  bounded: BoundedToolOutput,
  _locale: ScreenLocale,
  _command?: string,
): CollapsedToolSummary {
  const retained = bounded.lines;
  const total = bounded.totalLines;
  const toolName = sanitizeSingleLine(item.name).toLowerCase();
  const isCmd = isCommandTool(toolName);
  const diffMode = isDiffContent(retained, { toolName: item.name, explicit: item.isDiff });
  const { failed, exitMarker, stripMarker } = resolveExitAuthority(item, toolName, retained);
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

  const neutralEmptySearch =
    item.metrics?.result?.kind === "search" && item.metrics.result.count === 0;
  if (retained.length === 0) {
    return out([], "dim", diffMode, neutralEmptySearch ? 0 : total);
  }
  const minStripIndex =
    bounded.droppedMiddle > 0 ? Math.min(bounded.headCount, retained.length) : 0;
  const { lines: effective, strippedCount } = stripTrailingMarker(
    retained,
    stripMarker,
    minStripIndex,
  );
  const nonEmpty = effective.filter((l) => l.trim());
  const pool = nonEmpty.length > 0 ? nonEmpty : effective;
  const short = total <= 2 && retained.length <= 2;

  if (failed) {
    const failureRows = pool.length > 0 ? pickFailureLines(pool, exitMarker) : [];
    const baseTotal = isCmd
      ? Math.max(0, total - strippedCount - countOuterPadding(effective, bounded))
      : Math.max(0, total - strippedCount);
    return out(failureRows, "danger", diffMode, Math.max(0, baseTotal - failureRows.length));
  }
  if (toolName === "read_file" && item.status === "done") return out([], "dim", diffMode, total);
  if (
    neutralEmptySearch &&
    (nonEmpty.length === 0 || (nonEmpty.length === 1 && nonEmpty[0]!.trim() === "[no output]"))
  ) {
    return out([], "dim", false, 0);
  }
  if (diffMode) {
    if (short) return out(effective, "diff", true);
    if (item.status === "running") return out(pool.slice(-2), "diff", true);
    return out(pickDiffLines(effective, pool), "diff", true);
  }
  if (isCmd && (item.status === "running" || item.status === "done")) {
    const preview = pickCommandPreview(effective, bounded, strippedCount);
    return out(preview.rows, "dim", false, preview.hiddenLines);
  }
  if (short) return out(effective, "dim", false);
  if (item.status === "running") return out(pool.slice(-2), "dim", false);

  const clean = nonEmpty.filter((l) => !NOISE_RE.test(l.trim()));
  const src = clean.length > 0 ? clean : pool;
  return out(src.length <= 2 ? src : [src[0]!, src.at(-1)!]);
}
