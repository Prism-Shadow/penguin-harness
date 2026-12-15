/**
 * Pure classification and verified result-count extractors for tool calls.
 *
 * Every count returned here is backed by structured metadata or exact tool output structure;
 * truncated, ambiguous, or error outputs return `undefined` (unknown `—`) rather than guessing
 * or fabricating zero values.
 */
import type { ToolOutputCommandMeta, ToolStatus } from "@prismshadow/penguin-core";
import { DETACHED_TOOL_NOTE_PREFIX, MCP_TOOL_PREFIX } from "@prismshadow/penguin-core";

/** High-level tool family used for local status & result presentation. */
export type ToolMetricCategory =
  "command" | "file_read" | "file_write" | "file_edit" | "search" | "mcp" | "subagent" | "other";

/**
 * Structured command outcome facts sourced from core's `ToolOutputCommandMeta` (never scraped
 * from stdout, never defaulting `completed` to `exitCode: 0`).
 */
export interface ToolCommandOutcome {
  /** Process exit code when exited normally (including `0`); `null` when signaled or unknown; `undefined` while running in background. */
  readonly exitCode?: number | null;
  /** Terminating signal name (e.g. `"SIGTERM"`, `"SIGINT"`) when signaled; `null` on normal exit; `undefined` while running in background. */
  readonly signal?: string | null;
  /** True when the command is running in the background (launched in background, promoted past yield, detached, or still running after poll). */
  readonly background: boolean;
  /** Background command registry handle (`proc-...`), when present. */
  readonly processId?: string;
  /** Server-reported pre-truncation UTF-8 output bytes emitted by the subprocess during this call, when present. */
  readonly rawOutputBytes?: number;
}

/** Confirmed added/removed line counts from a complete diff (never guessed from partial/truncated hunks). */
export interface ToolDiffLineCounts {
  readonly addedLines: number;
  readonly removedLines: number;
}

/** Tool-specific verified result counts (omitted when unknown or truncated — never fabricated). */
export type ToolMetricResult =
  | {
      readonly kind: "file_read";
      /** Exact lines returned for a text read (`0` for an empty file); omitted for image reads or truncated outputs without range notes. */
      readonly lines?: number;
      /** Exact total lines in the file when reported by `read_file`. */
      readonly totalLines?: number;
      /** True when more lines remain beyond the returned window. */
      readonly hasMore?: boolean;
      /** Image count when `read_file` took the image branch. */
      readonly images?: number;
    }
  | {
      readonly kind: "file_write";
      readonly action: "created" | "overwrote";
      /** Exact lines written (`0` for an empty file). */
      readonly lines: number;
      /** Exact UTF-8 bytes written. */
      readonly bytes: number;
      /** Present only when `write_file` produced a confirmed diff against the previous content. */
      readonly diff?: ToolDiffLineCounts;
    }
  | {
      readonly kind: "file_edit";
      /** Exact replacement count reported by `edit_file`. */
      readonly replacements: number;
      /** Present only when all replacement hunks were shown without omission or truncation. */
      readonly diff?: ToolDiffLineCounts;
    }
  | {
      readonly kind: "search";
      /** Whether `count` measures matching lines/hits or matched files. */
      readonly unit: "matches" | "files";
      /** Verified match or file count (`0` is a confirmed zero, distinct from unknown `undefined`). */
      readonly count: number;
      /** Distinct matched file count when determinable alongside match count. */
      readonly fileCount?: number;
    };

/** Parsed MCP server and tool identity for `mcp__<server>__<tool>` calls. */
export interface ToolMcpInfo {
  readonly server: string;
  readonly tool: string;
}

/** Input needed to derive verified tool-specific result counts on settlement. */
export interface ToolMetricResultInput {
  readonly name: string;
  readonly argumentsText: string;
  /** Full complete `tool_call_output.output` text BEFORE client-side bounding. */
  readonly rawOutput: string;
  readonly status: ToolStatus;
  readonly imageCount: number;
  readonly command?: ToolCommandOutcome;
}

const ENV_TRUNCATED_LINE_RE = /^\[output truncated: kept first \d+ and last \d+ of \d+ chars\]$/;
const DROPPED_BUFFER_LINE_RE = /^\[\.\.\. \d+ chars of earlier .* dropped \.\.\.\]$/;
const READ_EMPTY_RE = /^".*" is an empty file \(0 lines\)\.$/;
const READ_IMAGE_LINE_RE = /^image\/[a-z0-9.+-]+,\s/i;
const READ_NUMBERED_LINE_RE = /^\s*\d+\t/;
const READ_CONTINUATION_RE =
  /^\[file has (?:(\d+) lines total|more than (\d+) lines); showing (\d+)-(\d+)(?: \(output limit reached\))? — call again with offset to continue\]$/;
const WRITE_HEADER_RE = /^(Created|Overwrote) ".*" \((\d+) lines?, (\d+) bytes?\)\.$/;
const WRITE_SUMMARY_DIFF_RE = /^\+(\d+)\/[−-](\d+) lines vs the previous content/;
const EDIT_HEADER_RE = /^Replaced (\d+) occurrences? in ".*"\.$/;
const EDIT_OMITTED_RE = /^…and \d+ more replacements?$/;
const GREP_MATCH_FILE_RE = /^([^\s:][^:]*):(\d+)(?::\d+)?:/;
const GREP_COUNT_FILE_RE = /^([^\s:][^:]*):(\d+)$/;
const ENV_ASSIGN_RE = /^([A-Za-z_][A-Za-z0-9_]*)=/;
const ANSI_ESCAPE_RE = /\x1b(?:\][^\x07\x1b]*(?:\x07|\x1b\\)|\[[0-?]*[ -/]*[@-~]|[@-Z\\-_])/g;
const GREP_CONFIG_ENV_VARS = new Set(["RIPGREP_CONFIG_PATH", "GREP_OPTIONS"]);

const GREP_DISQUALIFYING_LONG = new Set([
  "--context",
  "--before-context",
  "--after-context",
  "--heading",
  "--pretty",
  "--break",
  "--function-context",
  "--show-function",
  "--open-files-in-pager",
  "--json",
  "--stats",
  "--vimgrep",
  "--multiline",
  "--null",
  "--null-data",
  "--files-without-match",
  "--quiet",
  "--silent",
  "--help",
  "--version",
  "--debug",
  "--trace",
  "--passthru",
  "--only-matching",
  "--replace",
  "--field-match-separator",
  "--field-context-separator",
  "--context-separator",
  "--type-list",
  "--pcre2-version",
  "--generate",
  "--include-zero",
  "--count-matches",
]);

const GREP_DISQUALIFYING_SHORT = new Set([
  "A",
  "B",
  "C",
  "U",
  "L",
  "q",
  "o",
  "p",
  "W",
  "0",
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "Z",
  "V",
]);

const GREP_VALUE_LONG = new Set([
  "--regexp",
  "--file",
  "--glob",
  "--iglob",
  "--type",
  "--type-not",
  "--type-add",
  "--type-clear",
  "--max-count",
  "--max-depth",
  "--max-filesize",
  "--max-columns",
  "--encoding",
  "--engine",
  "--color",
  "--colors",
  "--hyperlink-format",
  "--path-separator",
  "--sort",
  "--sortr",
  "--threads",
  "--pre",
  "--pre-glob",
  "--hostname-bin",
  "--binary-files",
  "--devices",
  "--directories",
  "--exclude",
  "--exclude-dir",
  "--exclude-from",
  "--include",
  "--label",
]);

const RG_VALUE_SHORT = new Set(["e", "f", "g", "t", "T", "m", "d", "E", "j", "M"]);
const GREP_VALUE_SHORT = new Set(["e", "f", "m", "d", "D"]);
const GIT_GREP_VALUE_SHORT = new Set(["e", "f", "m"]);

const FIND_DISQUALIFYING = new Set([
  "-exec",
  "-execdir",
  "-ok",
  "-okdir",
  "-delete",
  "-print0",
  "-printf",
  "-ls",
  "-fls",
  "-fprint",
  "-fprint0",
  "-fprintf",
  "-quit",
  "-o",
  "-or",
  ",",
  "(",
  ")",
  "-D",
  "--help",
  "--version",
]);

const FD_DISQUALIFYING = new Set([
  "-x",
  "--exec",
  "-X",
  "--exec-batch",
  "-0",
  "--print0",
  "-l",
  "--list-details",
  "--format",
  "-h",
  "--help",
  "-V",
  "--version",
  "--gen-completions",
]);
const FD_DISQUALIFYING_SHORT = new Set(["x", "X", "0", "l", "h", "V"]);
const FD_VALUE_SHORT = new Set(["d", "t", "e", "E", "c", "j", "S"]);

const GIT_LS_FILES_DISQUALIFYING = new Set([
  "-z",
  "-s",
  "-h",
  "--stage",
  "--format",
  "--debug",
  "--eol",
  "--help",
]);
const GIT_LS_FILES_DISQUALIFYING_SHORT = new Set(["z", "s", "h"]);
const GIT_LS_FILES_VALUE_SHORT = new Set(["x", "X"]);

type SearchCommandSpec =
  | { readonly family: "grep"; readonly mode: "matches" | "files" | "count" }
  | { readonly family: "files"; readonly mode: "files" };

/** Parses `mcp__<server>__<tool>` into its server and tool names, or undefined if not MCP. */
export function parseMcpToolName(name: string): ToolMcpInfo | undefined {
  if (!name.startsWith(MCP_TOOL_PREFIX)) return undefined;
  const rest = name.slice(MCP_TOOL_PREFIX.length);
  const sep = rest.indexOf("__");
  if (sep <= 0 || sep + 2 >= rest.length) return undefined;
  return { server: rest.slice(0, sep), tool: rest.slice(sep + 2) };
}

/** Extracts a string property from partial/complete JSON arguments (minimal fallback for streaming calls). */
function extractJsonStringField(argsJson: string, field: string): string | undefined {
  const key = `"${field}"`;
  const keyIndex = argsJson.indexOf(key);
  if (keyIndex === -1) return undefined;
  let i = keyIndex + key.length;
  while (/\s/.test(argsJson[i] ?? "")) i += 1;
  if (argsJson[i] !== ":") return undefined;
  i += 1;
  while (/\s/.test(argsJson[i] ?? "")) i += 1;
  if (argsJson[i] !== '"') return undefined;
  i += 1;
  let out = "";
  let escaped = false;
  for (; i < argsJson.length; i += 1) {
    const ch = argsJson[i]!;
    if (escaped) {
      if (ch === "n") out += "\n";
      else if (ch === "r") out += "\r";
      else if (ch === "t") out += "\t";
      else out += ch;
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      escaped = true;
      continue;
    }
    if (ch === '"') return out;
    out += ch;
  }
  return out.length > 0 ? out : undefined;
}

/** Extracts the shell command text from complete JSON arguments only (no streaming fallback). */
function parseExactCommandText(argsJson: string): string | undefined {
  if (!argsJson) return undefined;
  try {
    const parsed: unknown = JSON.parse(argsJson);
    if (parsed !== null && typeof parsed === "object") {
      const obj = parsed as Record<string, unknown>;
      if (typeof obj.cmd === "string" && obj.cmd.trim().length > 0) return obj.cmd;
      if (typeof obj.command === "string" && obj.command.trim().length > 0) return obj.command;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/** Extracts the shell command text (`cmd` or `command` alias) from `exec_command` arguments JSON. */
export function extractCommandText(argsJson: string): string | undefined {
  if (!argsJson) return undefined;
  const exact = parseExactCommandText(argsJson);
  if (exact !== undefined) return exact;
  try {
    JSON.parse(argsJson);
    return undefined;
  } catch {
    // Fall back to partial extraction while arguments are still streaming.
  }
  return extractJsonStringField(argsJson, "cmd") ?? extractJsonStringField(argsJson, "command");
}

/** Extracts `subagent_id` from `input_subagent` arguments JSON, when present. */
export function extractSubagentIdArg(argsJson: string): string | undefined {
  if (!argsJson) return undefined;
  try {
    const parsed: unknown = JSON.parse(argsJson);
    if (parsed !== null && typeof parsed === "object") {
      const sid = (parsed as Record<string, unknown>).subagent_id;
      return typeof sid === "string" && sid.length > 0 ? sid : undefined;
    }
  } catch {
    // Partial JSON fallback.
  }
  return extractJsonStringField(argsJson, "subagent_id");
}

/** Tokenizes a single simple shell command; returns null if shell operators or unclosed quotes exist. */
function tokenizeSimpleCommand(cmd: string): string[] | null {
  const trimmed = cmd.trim();
  if (!trimmed) return null;
  const tokens: string[] = [];
  let cur = "";
  let hasToken = false;
  let quote: "'" | '"' | null = null;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i]!;
    if (quote === "'") {
      if (ch === "'") quote = null;
      else cur += ch;
      continue;
    }
    if (quote === '"') {
      if (ch === '"') {
        quote = null;
      } else if (ch === "`" || (ch === "$" && trimmed[i + 1] === "(")) {
        return null;
      } else if (ch === "\\") {
        if (i + 1 >= trimmed.length) return null;
        const next = trimmed[i + 1]!;
        if (next === "\n" || next === "\r") return null;
        if (next === '"' || next === "\\" || next === "$" || next === "`") {
          i += 1;
          cur += next;
        } else {
          cur += ch;
        }
      } else {
        cur += ch;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      hasToken = true;
      continue;
    }
    if (ch === "\\") {
      if (i + 1 >= trimmed.length) return null;
      const next = trimmed[i + 1]!;
      if (next === "\n" || next === "\r") return null;
      i += 1;
      cur += next;
      hasToken = true;
      continue;
    }
    if (ch === "#" && !hasToken) return null;
    if (
      ch === "|" ||
      ch === ";" ||
      ch === "&" ||
      ch === ">" ||
      ch === "<" ||
      ch === "\n" ||
      ch === "\r" ||
      ch === "`" ||
      ch === "(" ||
      ch === ")"
    ) {
      return null;
    }
    if (ch === "$") {
      const next = trimmed[i + 1];
      if (
        next === "(" ||
        next === "'" ||
        next === '"' ||
        (next !== undefined && /[A-Za-z0-9_{@*?#!-]/.test(next))
      ) {
        return null;
      }
    }
    if (/\s/.test(ch)) {
      if (hasToken) {
        tokens.push(cur);
        cur = "";
        hasToken = false;
      }
      continue;
    }
    cur += ch;
    hasToken = true;
  }
  if (quote !== null) return null;
  if (hasToken) tokens.push(cur);
  return tokens.length > 0 ? tokens : null;
}

function classifySearchCommand(cmd: string): SearchCommandSpec | null {
  const tokens = tokenizeSimpleCommand(cmd);
  if (!tokens) return null;

  let idx = 0;
  while (idx < tokens.length) {
    const envMatch = ENV_ASSIGN_RE.exec(tokens[idx]!);
    if (!envMatch) break;
    if (GREP_CONFIG_ENV_VARS.has(envMatch[1]!)) return null;
    idx += 1;
  }
  if (idx >= tokens.length) return null;

  const bin = tokens[idx]!.replace(/^.*[\\/]/, "").toLowerCase();
  const rest = tokens.slice(idx + 1);

  if (bin === "rg" || bin === "grep" || (bin === "git" && rest[0] === "grep")) {
    const args = bin === "git" ? rest.slice(1) : rest;
    const valueShort =
      bin === "rg" ? RG_VALUE_SHORT : bin === "grep" ? GREP_VALUE_SHORT : GIT_GREP_VALUE_SHORT;
    let mode: "matches" | "files" | "count" | null = null;
    let rgFilesOnly = false;
    const setMode = (next: "files" | "count"): boolean => {
      if (mode !== null && mode !== next) return false;
      mode = next;
      return true;
    };
    for (let i = 0; i < args.length; i += 1) {
      const arg = args[i]!;
      if (arg === "--") break;
      if (!arg.startsWith("-") || arg === "-") continue;
      if (arg.startsWith("--")) {
        const eq = arg.indexOf("=");
        const flag = eq === -1 ? arg : arg.slice(0, eq);
        if (GREP_DISQUALIFYING_LONG.has(flag)) return null;
        if (flag === "--files" && bin === "rg") {
          rgFilesOnly = true;
          if (!setMode("files")) return null;
          continue;
        }
        if (flag === "--files-with-matches" || flag === "--name-only") {
          if (!setMode("files")) return null;
          continue;
        }
        if (flag === "--count") {
          if (!setMode("count")) return null;
          continue;
        }
        if (flag === "--max-count") {
          const val = eq === -1 ? args[i + 1] : arg.slice(eq + 1);
          if (val === "0") return null;
          if (eq === -1) i += 1;
          continue;
        }
        if (eq === -1 && GREP_VALUE_LONG.has(flag)) {
          i += 1; // skip value token
        }
        continue;
      }
      // Short flags (possibly bundled, e.g. `-rn`, `-c`, `-A2`).
      for (let j = 1; j < arg.length; j += 1) {
        const ch = arg[j]!;
        if (
          GREP_DISQUALIFYING_SHORT.has(ch) ||
          (bin === "rg" && (ch === "h" || ch === "r")) ||
          (bin === "grep" && ch === "z") ||
          (bin === "git" && (ch === "h" || ch === "z" || ch === "O"))
        ) {
          return null;
        }
        if (ch === "l") {
          if (!setMode("files")) return null;
        } else if (ch === "c") {
          if (!setMode("count")) return null;
        } else if (valueShort.has(ch)) {
          const val = j === arg.length - 1 ? args[i + 1] : arg.slice(j + 1);
          if (ch === "m" && val === "0") return null;
          if (j === arg.length - 1) i += 1; // value is the next token
          break; // remainder of this token is the option value
        }
      }
    }
    if (rgFilesOnly) return { family: "files", mode: "files" };
    return { family: "grep", mode: mode ?? "matches" };
  }

  if (bin === "find") {
    let hasTypeFile = false;
    let sawPrint = false;
    for (let i = 0; i < rest.length; i += 1) {
      const arg = rest[i]!;
      if (FIND_DISQUALIFYING.has(arg)) return null;
      if (arg === "-print") {
        if (!hasTypeFile || sawPrint) return null;
        sawPrint = true;
        continue;
      }
      if (arg === "-type") {
        const prev = i > 0 ? rest[i - 1] : undefined;
        if (prev === "!" || prev === "-not" || rest[i + 1] !== "f") return null;
        hasTypeFile = true;
        i += 1;
      }
    }
    return hasTypeFile ? { family: "files", mode: "files" } : null;
  }

  if (bin === "fd" || bin === "fdfind") {
    let hasTypeFile = false;
    for (let i = 0; i < rest.length; i += 1) {
      const arg = rest[i]!;
      if (arg === "--") break;
      if (!arg.startsWith("-") || arg === "-") continue;
      if (arg.startsWith("--")) {
        const eq = arg.indexOf("=");
        const flag = eq === -1 ? arg : arg.slice(0, eq);
        if (FD_DISQUALIFYING.has(flag)) return null;
        if (flag === "--type") {
          const val = eq === -1 ? rest[i + 1] : arg.slice(eq + 1);
          if (val !== "f" && val !== "file") return null;
          hasTypeFile = true;
          if (eq === -1) i += 1;
        }
        continue;
      }
      for (let j = 1; j < arg.length; j += 1) {
        const ch = arg[j]!;
        if (FD_DISQUALIFYING_SHORT.has(ch)) return null;
        if (FD_VALUE_SHORT.has(ch)) {
          if (ch === "t") {
            const val = j === arg.length - 1 ? rest[i + 1] : arg.slice(j + 1);
            if (val !== "f" && val !== "file") return null;
            hasTypeFile = true;
          }
          if (j === arg.length - 1) i += 1;
          break;
        }
      }
    }
    return hasTypeFile ? { family: "files", mode: "files" } : null;
  }

  if (bin === "git" && rest[0] === "ls-files") {
    const args = rest.slice(1);
    for (let i = 0; i < args.length; i += 1) {
      const arg = args[i]!;
      if (arg === "--") break;
      if (!arg.startsWith("-") || arg === "-") continue;
      if (arg.startsWith("--")) {
        const flag = arg.includes("=") ? arg.slice(0, arg.indexOf("=")) : arg;
        if (GIT_LS_FILES_DISQUALIFYING.has(flag)) return null;
        continue;
      }
      for (let j = 1; j < arg.length; j += 1) {
        const ch = arg[j]!;
        if (GIT_LS_FILES_DISQUALIFYING_SHORT.has(ch)) return null;
        if (GIT_LS_FILES_VALUE_SHORT.has(ch)) {
          if (j === arg.length - 1) i += 1;
          break;
        }
      }
    }
    return { family: "files", mode: "files" };
  }

  return null;
}

/** Classifies a tool call into its presentation/metrics category. */
export function classifyToolCategory(name: string, argumentsText = ""): ToolMetricCategory {
  if (name === "read_file") return "file_read";
  if (name === "write_file") return "file_write";
  if (name === "edit_file") return "file_edit";
  if (name === "run_subagent" || name === "input_subagent") return "subagent";
  if (name.startsWith(MCP_TOOL_PREFIX)) return "mcp";
  if (name === "exec_command") {
    const cmd = extractCommandText(argumentsText);
    if (cmd !== undefined && classifySearchCommand(cmd) !== null) return "search";
    return "command";
  }
  if (name === "input_command") return "command";
  return "other";
}

/** Converts AMSP `ToolOutputCommandMeta` (`snake_case`) into `ToolCommandOutcome` (`camelCase`). */
export function normalizeCommandOutcome(
  meta: ToolOutputCommandMeta | undefined,
): ToolCommandOutcome | undefined {
  if (meta === undefined) return undefined;
  const exitCode =
    meta.exit_code === null
      ? null
      : typeof meta.exit_code === "number" && Number.isFinite(meta.exit_code)
        ? Math.trunc(meta.exit_code)
        : undefined;
  const signal =
    meta.signal === null
      ? null
      : typeof meta.signal === "string" && meta.signal.length > 0
        ? meta.signal
        : undefined;
  const background = meta.background === true;
  const processId =
    typeof meta.process_id === "string" && meta.process_id.length > 0 ? meta.process_id : undefined;
  const rawOutputBytes =
    typeof meta.raw_output_bytes === "number" &&
    Number.isFinite(meta.raw_output_bytes) &&
    meta.raw_output_bytes >= 0
      ? Math.floor(meta.raw_output_bytes)
      : undefined;

  if (
    exitCode === undefined &&
    signal === undefined &&
    !background &&
    processId === undefined &&
    rawOutputBytes === undefined
  ) {
    return undefined;
  }

  return {
    ...(exitCode !== undefined ? { exitCode } : {}),
    ...(signal !== undefined ? { signal } : {}),
    background,
    ...(processId !== undefined ? { processId } : {}),
    ...(rawOutputBytes !== undefined ? { rawOutputBytes } : {}),
  };
}

/** Whether a `run_subagent` / `input_subagent` output note reports background continuation. */
export function isSubagentBackgroundOutput(output: string): boolean {
  if (!output) return false;
  const lines = splitOutputLines(output);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i]!.trim();
    if (!line) continue;
    return (
      line.startsWith("[subagent running in background with subagent_id ") ||
      line.startsWith("[subagent running with subagent_id ") ||
      line.startsWith("[subagent still running with subagent_id ") ||
      line.startsWith(`${DETACHED_TOOL_NOTE_PREFIX} with subagent_id `)
    );
  }
  return false;
}

function splitOutputLines(raw: string): string[] {
  if (raw.length === 0) return [];
  const trimmed = raw.endsWith("\n") ? raw.slice(0, -1) : raw;
  return trimmed.length === 0 ? [] : trimmed.split("\n");
}

function hasTruncationMarker(lines: readonly string[]): boolean {
  return lines.some((l) => ENV_TRUNCATED_LINE_RE.test(l) || DROPPED_BUFFER_LINE_RE.test(l));
}

const DIFF_HUNK_HEADER_RE = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/;

function countUnifiedHunkLines(lines: readonly string[]): ToolDiffLineCounts | undefined {
  let oldRem = 0;
  let newRem = 0;
  let inHunk = false;
  let addedLines = 0;
  let removedLines = 0;
  let sawHunk = false;
  for (const line of lines) {
    const header = DIFF_HUNK_HEADER_RE.exec(line);
    if (header) {
      if (inHunk && (oldRem !== 0 || newRem !== 0)) return undefined;
      oldRem = header[1] !== undefined ? Number.parseInt(header[1], 10) : 1;
      newRem = header[2] !== undefined ? Number.parseInt(header[2], 10) : 1;
      inHunk = oldRem > 0 || newRem > 0;
      sawHunk = true;
      continue;
    }
    if (!inHunk) continue;
    if (line.startsWith("+") && newRem > 0) {
      addedLines += 1;
      newRem -= 1;
    } else if (line.startsWith("-") && oldRem > 0) {
      removedLines += 1;
      oldRem -= 1;
    } else if (line.startsWith(" ") && oldRem > 0 && newRem > 0) {
      oldRem -= 1;
      newRem -= 1;
    } else {
      return undefined;
    }
    if (oldRem === 0 && newRem === 0) inHunk = false;
  }
  if (!sawHunk || oldRem !== 0 || newRem !== 0) return undefined;
  return { addedLines, removedLines };
}

function parseReadFileResult(
  rawOutput: string,
  imageCount: number,
): Extract<ToolMetricResult, { kind: "file_read" }> | undefined {
  if (imageCount > 0) return { kind: "file_read", images: imageCount };
  const trimmed = rawOutput.trim();
  if (READ_IMAGE_LINE_RE.test(trimmed)) return { kind: "file_read", images: 1 };
  if (READ_EMPTY_RE.test(trimmed)) {
    return { kind: "file_read", lines: 0, totalLines: 0, hasMore: false };
  }
  const lines = splitOutputLines(rawOutput);
  if (lines.length === 0) return undefined;

  const last = lines[lines.length - 1]!;
  const cont = READ_CONTINUATION_RE.exec(last);
  if (cont) {
    const totalLines = cont[1] !== undefined ? Number.parseInt(cont[1], 10) : undefined;
    const rangeStart = Number.parseInt(cont[3]!, 10);
    const rangeEnd = Number.parseInt(cont[4]!, 10);
    const shown = rangeEnd >= rangeStart ? rangeEnd - rangeStart + 1 : 0;
    return {
      kind: "file_read",
      lines: shown,
      ...(totalLines !== undefined ? { totalLines } : {}),
      hasMore: true,
    };
  }

  if (hasTruncationMarker(lines)) return undefined;

  let end = lines.length;
  if (end > 0 && lines[end - 1] === "(file uses CRLF line endings)") end -= 1;
  if (end === 0) return undefined;
  for (let i = 0; i < end; i += 1) {
    if (!READ_NUMBERED_LINE_RE.test(lines[i]!)) return undefined;
  }
  return { kind: "file_read", lines: end, totalLines: end, hasMore: false };
}

function parseWriteFileResult(
  rawOutput: string,
): Extract<ToolMetricResult, { kind: "file_write" }> | undefined {
  const lines = splitOutputLines(rawOutput);
  if (lines.length === 0) return undefined;
  const header = WRITE_HEADER_RE.exec(lines[0]!);
  if (!header) return undefined;

  const action = header[1] === "Created" ? "created" : "overwrote";
  const writtenLines = Number.parseInt(header[2]!, 10);
  const bytes = Number.parseInt(header[3]!, 10);

  let diff: ToolDiffLineCounts | undefined;
  if (action === "overwrote" && lines.length > 1) {
    const rest = lines.slice(1);
    if (rest[0] === "(content unchanged)") {
      diff = { addedLines: 0, removedLines: 0 };
    } else {
      const summary = WRITE_SUMMARY_DIFF_RE.exec(rest[0]!);
      if (summary) {
        diff = {
          addedLines: Number.parseInt(summary[1]!, 10),
          removedLines: Number.parseInt(summary[2]!, 10),
        };
      } else if (!hasTruncationMarker(rest)) {
        diff = countUnifiedHunkLines(rest);
      }
    }
  }

  return {
    kind: "file_write",
    action,
    lines: writtenLines,
    bytes,
    ...(diff !== undefined ? { diff } : {}),
  };
}

function parseEditFileResult(
  rawOutput: string,
): Extract<ToolMetricResult, { kind: "file_edit" }> | undefined {
  const lines = splitOutputLines(rawOutput);
  if (lines.length === 0) return undefined;
  const header = EDIT_HEADER_RE.exec(lines[0]!);
  if (!header) return undefined;

  const replacements = Number.parseInt(header[1]!, 10);
  const rest = lines.slice(1);
  const partial = rest.some((l) => EDIT_OMITTED_RE.test(l));
  const diff = !partial && !hasTruncationMarker(rest) ? countUnifiedHunkLines(rest) : undefined;

  return {
    kind: "file_edit",
    replacements,
    ...(diff !== undefined ? { diff } : {}),
  };
}

function stripAnsi(text: string): string {
  return text.includes("\x1b") ? text.replace(ANSI_ESCAPE_RE, "") : text;
}

function cleanSearchLine(line: string): string {
  const plain = stripAnsi(line);
  return plain.endsWith("\r") ? plain.slice(0, -1) : plain;
}

function parseSearchCommandResult(
  argumentsText: string,
  rawOutput: string,
  command: ToolCommandOutcome | undefined,
): Extract<ToolMetricResult, { kind: "search" }> | undefined {
  // Never guess search counts without structured command exit metadata.
  if (!command || command.background || command.signal != null) return undefined;
  if (typeof command.exitCode !== "number") return undefined;

  const cmd = parseExactCommandText(argumentsText);
  if (!cmd) return undefined;
  const spec = classifySearchCommand(cmd);
  if (!spec) return undefined;

  const rawLines = splitOutputLines(rawOutput);
  if (hasTruncationMarker(rawLines)) return undefined;

  // Strip Environment's synthetic trailing notes that are not subprocess output.
  let bodyLines = rawLines;
  if (
    command.exitCode !== 0 &&
    bodyLines.length > 0 &&
    bodyLines[bodyLines.length - 1] === `[exit code: ${command.exitCode}]`
  ) {
    bodyLines = bodyLines.slice(0, -1);
  }
  if (
    bodyLines.length === 1 &&
    bodyLines[0] === "[no output]" &&
    (command.rawOutputBytes === undefined || command.rawOutputBytes === 0)
  ) {
    bodyLines = [];
  }

  if (spec.family === "files") {
    if (command.exitCode !== 0) return undefined;
    const nonEmpty = bodyLines.map(cleanSearchLine).filter((l) => l.length > 0);
    return { kind: "search", unit: "files", count: nonEmpty.length };
  }

  // Grep family: exit 1 with empty body is a confirmed zero-match result; exit >= 2 is an error.
  if (command.exitCode === 1) {
    if (
      bodyLines.length > 0 ||
      (command.rawOutputBytes !== undefined && command.rawOutputBytes > 0)
    ) {
      return undefined;
    }
    return {
      kind: "search",
      unit: spec.mode === "files" ? "files" : "matches",
      count: 0,
    };
  }
  if (command.exitCode !== 0) return undefined;

  // Exit 0 in the grep family requires at least one output line; empty stdout contradicts exit 0.
  const cleaned = bodyLines.map(cleanSearchLine);
  if (cleaned.length === 0) return undefined;

  if (spec.mode === "files") {
    const nonEmpty = cleaned.filter((l) => l.length > 0);
    if (nonEmpty.length === 0) return undefined;
    return { kind: "search", unit: "files", count: nonEmpty.length };
  }

  if (spec.mode === "count") {
    const nonEmpty = cleaned.filter((l) => l.trim().length > 0);
    if (nonEmpty.length === 0) return undefined;
    if (nonEmpty.length === 1 && /^\d+$/.test(nonEmpty[0]!.trim())) {
      return {
        kind: "search",
        unit: "matches",
        count: Number.parseInt(nonEmpty[0]!.trim(), 10),
      };
    }
    const files = new Set<string>();
    let total = 0;
    for (const line of nonEmpty) {
      const m = GREP_COUNT_FILE_RE.exec(line.trim());
      if (!m) return undefined;
      const n = Number.parseInt(m[2]!, 10);
      if (n > 0) files.add(m[1]!);
      total += n;
    }
    return {
      kind: "search",
      unit: "matches",
      count: total,
      ...(files.size > 0 ? { fileCount: files.size } : {}),
    };
  }

  // Standard match lines.
  const files = new Set<string>();
  let allFilePrefixed = true;
  for (const line of cleaned) {
    const m = GREP_MATCH_FILE_RE.exec(line);
    if (m) files.add(m[1]!);
    else allFilePrefixed = false;
  }
  return {
    kind: "search",
    unit: "matches",
    count: cleaned.length,
    ...(allFilePrefixed && files.size > 0 ? { fileCount: files.size } : {}),
  };
}

/** Derives verified tool-specific result counts on settlement, or `undefined` when unconfirmed. */
export function parseToolMetricResult(input: ToolMetricResultInput): ToolMetricResult | undefined {
  if (input.status !== "completed") return undefined;
  switch (input.name) {
    case "read_file":
      return parseReadFileResult(input.rawOutput, input.imageCount);
    case "write_file":
      return parseWriteFileResult(input.rawOutput);
    case "edit_file":
      return parseEditFileResult(input.rawOutput);
    case "exec_command":
      return parseSearchCommandResult(input.argumentsText, input.rawOutput, input.command);
    default:
      return undefined;
  }
}
