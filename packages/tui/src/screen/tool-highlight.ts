import {
  highlightCodeLine,
  isHighlightBudgetExhausted,
  isLikelyPathToken,
  MAX_HIGHLIGHT_LINE_CHARS,
  type HighlightBudget,
  type HighlightLanguage,
  type HighlightLineOptions,
  type HighlightLineResult,
  type HighlightLineState,
  type SyntaxPalette,
} from "./markdown/highlight.js";
import type { ScreenTheme, TerminalAppearance, TerminalColorDepth } from "./theme.js";
import type { ReadOnlyToolKind } from "./tool-group-copy.js";
import {
  REDACTED_PEM_BLOCK,
  REDACTED_TOKEN,
  sanitizeAndRedactLine,
  sanitizeAndRedactSingleLine,
} from "./tool-redact.js";
import type { CollapsedToolRow, ToolHeaderParts } from "./tool-summary.js";
import type { ToolTranscriptItem } from "./types.js";

/** Semantic ANSI palette for Bash commands, JSON, paths, diffs, and tool execution output. */
export interface ToolHighlightPalette extends SyntaxPalette {
  readonly key: (text: string) => string;
  readonly command: (text: string) => string;
  readonly flag: (text: string) => string;
  readonly path: (text: string) => string;
  readonly operator: (text: string) => string;
  readonly pass: (text: string) => string;
  readonly passStrong: (text: string) => string;
  readonly fail: (text: string) => string;
  readonly failStrong: (text: string) => string;
  readonly warn: (text: string) => string;
  readonly warnStrong: (text: string) => string;
  readonly muted: (text: string) => string;
  readonly cacheKey: string;
}

export type ToolThemeLike =
  Pick<ScreenTheme, "colorEnabled" | "colorDepth" | "appearance"> | ToolHighlightPalette;

export type ToolOutputHighlightMode =
  "auto" | "diff" | "json" | "shell" | "ts" | "python" | "plain";

export interface ToolOutputHighlightContext {
  readonly toolName?: string;
  readonly summary?: string;
  readonly command?: string;
  readonly diffMode?: boolean;
  readonly mode?: ToolOutputHighlightMode;
  /** Set true when the caller already sanitized and redacted the text (e.g. via `boundToolLines`). */
  readonly preSanitized?: boolean;
}

export interface ToolHighlightOptions extends HighlightLineOptions {
  readonly preSanitized?: boolean;
}

export interface StyledToolHeaderParts {
  readonly primary: string;
  readonly secondary?: string;
  readonly command?: string;
  readonly budgetDegraded: boolean;
}

interface RawToolSgrSpec {
  readonly command: string;
  readonly keyword: string;
  readonly flag: string;
  readonly key: string;
  readonly string: string;
  readonly path: string;
  readonly number: string;
  readonly operator: string;
  readonly comment: string;
  readonly pass: string;
  readonly fail: string;
  readonly warn: string;
  readonly diffHunk: string;
}

const SPEC_TRUECOLOR_DARK: RawToolSgrSpec = {
  command: "38;2;122;186;255",
  keyword: "38;2;203;166;247",
  flag: "38;2;137;220;235",
  key: "38;2;137;220;235",
  string: "38;2;166;227;161",
  path: "38;2;118;224;196",
  number: "38;2;250;179;135",
  operator: "38;2;182;190;214",
  comment: "38;2;147;153;178",
  pass: "38;2;166;227;161",
  fail: "38;2;243;139;168",
  warn: "38;2;246;216;132",
  diffHunk: "38;2;137;220;235",
};

const SPEC_TRUECOLOR_LIGHT: RawToolSgrSpec = {
  command: "38;2;12;96;212",
  keyword: "38;2;136;57;239",
  flag: "38;2;18;126;134",
  key: "38;2;18;126;134",
  string: "38;2;42;134;42",
  path: "38;2;12;128;106",
  number: "38;2;204;76;10",
  operator: "38;2;78;86;108",
  comment: "38;2;100;106;126",
  pass: "38;2;26;127;55",
  fail: "38;2;207;34;46",
  warn: "38;2;142;96;0",
  diffHunk: "38;2;18;126;134",
};

const SPEC_256_DARK: RawToolSgrSpec = {
  command: "38;5;75",
  keyword: "38;5;183",
  flag: "38;5;117",
  key: "38;5;117",
  string: "38;5;114",
  path: "38;5;115",
  number: "38;5;216",
  operator: "38;5;146",
  comment: "38;5;103",
  pass: "38;5;114",
  fail: "38;5;211",
  warn: "38;5;222",
  diffHunk: "38;5;117",
};

const SPEC_256_LIGHT: RawToolSgrSpec = {
  command: "38;5;25",
  keyword: "38;5;92",
  flag: "38;5;30",
  key: "38;5;30",
  string: "38;5;28",
  path: "38;5;30",
  number: "38;5;166",
  operator: "38;5;60",
  comment: "38;5;242",
  pass: "38;5;28",
  fail: "38;5;160",
  warn: "38;5;136",
  diffHunk: "38;5;30",
};

const SPEC_BASIC: RawToolSgrSpec = {
  command: "36",
  keyword: "35",
  flag: "36",
  key: "36",
  string: "32",
  path: "36",
  number: "33",
  operator: "90",
  comment: "90",
  pass: "32",
  fail: "31",
  warn: "33",
  diffHunk: "36",
};

const identity = (text: string): string => text;
const wrapFg = (fg: string): ((text: string) => string) => {
  const open = `\x1b[${fg}m`;
  return (text) => (text.length === 0 ? "" : `${open}${text}\x1b[39m`);
};
const wrapBoldFg = (fg: string): ((text: string) => string) => {
  const open = `\x1b[1;${fg}m`;
  return (text) => (text.length === 0 ? "" : `${open}${text}\x1b[22;39m`);
};
const wrapBold = (text: string): string => (text.length === 0 ? "" : `\x1b[1m${text}\x1b[22m`);

const PALETTE_CACHE = new Map<string, ToolHighlightPalette>();

function resolveSpec(
  colorDepth: TerminalColorDepth,
  appearance: TerminalAppearance,
): RawToolSgrSpec {
  if (colorDepth === "truecolor") {
    return appearance === "light" ? SPEC_TRUECOLOR_LIGHT : SPEC_TRUECOLOR_DARK;
  }
  if (colorDepth === "256") {
    return appearance === "light" ? SPEC_256_LIGHT : SPEC_256_DARK;
  }
  return SPEC_BASIC;
}

/** Build or reuse a contrast-calibrated semantic highlight palette for a `ScreenTheme`. */
export function createToolHighlightPalette(
  theme: Pick<ScreenTheme, "colorEnabled" | "colorDepth" | "appearance">,
): ToolHighlightPalette {
  const enabled = theme.colorEnabled && theme.colorDepth !== "none";
  const cacheKey = enabled ? `${theme.colorDepth}:${theme.appearance}` : "none";
  const existing = PALETTE_CACHE.get(cacheKey);
  if (existing) return existing;

  let palette: ToolHighlightPalette;
  if (!enabled) {
    palette = {
      colorEnabled: false,
      cacheKey,
      keyword: identity,
      string: identity,
      comment: identity,
      number: identity,
      symbol: identity,
      diffHeader: identity,
      diffHunk: identity,
      diffAdd: identity,
      diffRemove: identity,
      diffContext: identity,
      key: identity,
      command: identity,
      flag: identity,
      path: identity,
      operator: identity,
      pass: identity,
      passStrong: identity,
      fail: identity,
      failStrong: identity,
      warn: identity,
      warnStrong: identity,
      muted: identity,
    };
  } else {
    const spec = resolveSpec(theme.colorDepth, theme.appearance);
    const comment = wrapFg(spec.comment);
    const pass = wrapFg(spec.pass);
    const fail = wrapFg(spec.fail);
    const warn = wrapFg(spec.warn);
    const flag = wrapFg(spec.flag);
    palette = {
      colorEnabled: true,
      cacheKey,
      keyword: wrapFg(spec.keyword),
      string: wrapFg(spec.string),
      comment,
      number: wrapFg(spec.number),
      symbol: flag,
      diffHeader: wrapBold,
      diffHunk: wrapFg(spec.diffHunk),
      diffAdd: pass,
      diffRemove: fail,
      diffContext: comment,
      key: wrapFg(spec.key),
      command: wrapFg(spec.command),
      flag,
      path: wrapFg(spec.path),
      operator: wrapFg(spec.operator),
      pass,
      passStrong: wrapBoldFg(spec.pass),
      fail,
      failStrong: wrapBoldFg(spec.fail),
      warn,
      warnStrong: wrapBoldFg(spec.warn),
      muted: comment,
    };
  }

  PALETTE_CACHE.set(cacheKey, palette);
  return palette;
}

/** Resolve either a `ScreenTheme` or a pre-built `ToolHighlightPalette`. */
export function resolveToolHighlightPalette(themeOrPalette: ToolThemeLike): ToolHighlightPalette {
  return "cacheKey" in themeOrPalette ? themeOrPalette : createToolHighlightPalette(themeOrPalette);
}

const COMMAND_TOOL_NAMES = new Set([
  "exec_command",
  "input_command",
  "bash",
  "shell",
  "run_command",
]);
const READ_TOOL_NAMES = new Set(["read_file", "read", "view_file", "read_text_file", "read_files"]);
const PATH_VERB_RE = /^(Read|Edit|Write|List|Search|读取|编辑|写入|列出|搜索)(\s+)(.+)$/;
const EXIT_FAIL_RE = /^\[(?:exit code: (?:-?[1-9]\d*|unknown)|terminated by signal [^\s\]]+)\]$/;
const EXIT_OK_RE = /^\[exit code: 0\]$/;
const TRUNCATED_MARKER_RE = /^\[(?:output truncated:|output archived|earlier output dropped:)/;
const DIFF_HEADER_LINE_RE = /^(?:diff --git |(?:\+{3}|-{3}) )/;
const DIFF_HUNK_LINE_RE = /^@@ .+ @@/;
const SHELL_PROMPT_LINE_RE = /^[ \t]*\$[ \t]+\S/;
const DIAG_PREFIX_RE = /^([ \t]*)([^\s:()]+)(:\d+(?::\d+)?:|\(\d+,\d+\):)(.*)$/;

function isWhitespaceCode(code: number): boolean {
  return code === 32 || (code >= 9 && code <= 13) || code === 160;
}

function isDigitCode(code: number): boolean {
  return code >= 48 && code <= 57;
}

function isHexCode(code: number): boolean {
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 70) || (code >= 97 && code <= 102);
}

function isWordStartCode(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95;
}

function isWordCharCode(code: number): boolean {
  return isWordStartCode(code) || isDigitCode(code);
}

function splitPathLocation(token: string): { base: string; loc: string } | null {
  const n = token.length;
  if (n < 3) return null;
  const last = token.charCodeAt(n - 1);
  if (last === 41 /* ) */) {
    let i = n - 2;
    const colEnd = i + 1;
    while (i >= 0 && isDigitCode(token.charCodeAt(i))) i -= 1;
    if (i + 1 === colEnd || i < 0 || token.charCodeAt(i) !== 44 /* , */) return null;
    const lineEnd = i;
    i -= 1;
    while (i >= 0 && isDigitCode(token.charCodeAt(i))) i -= 1;
    if (i + 1 === lineEnd || i <= 0 || token.charCodeAt(i) !== 40 /* ( */) return null;
    return { base: token.slice(0, i), loc: token.slice(i) };
  }
  if (!isDigitCode(last)) return null;
  let i = n - 1;
  while (i >= 0 && isDigitCode(token.charCodeAt(i))) i -= 1;
  if (i <= 0 || token.charCodeAt(i) !== 58 /* : */) return null;
  let splitIdx = i;
  let j = i - 1;
  const lineEnd = i;
  while (j >= 0 && isDigitCode(token.charCodeAt(j))) j -= 1;
  if (j + 1 < lineEnd && j > 0 && token.charCodeAt(j) === 58 /* : */) {
    splitIdx = j;
  }
  return { base: token.slice(0, splitIdx), loc: token.slice(splitIdx) };
}

function parseSearchScoped(
  text: string,
): { query: string; openParen: string; scope: string; closeParen: string } | null {
  if (!text.endsWith(")")) return null;
  const openIdx = text.lastIndexOf("(");
  if (openIdx <= 1 || openIdx >= text.length - 2) return null;
  if (text.indexOf(")", openIdx + 1) !== text.length - 1) return null;
  let wsStart = openIdx;
  while (wsStart > 1 && isWhitespaceCode(text.charCodeAt(wsStart - 1))) {
    wsStart -= 1;
  }
  if (wsStart === openIdx) return null;
  return {
    query: text.slice(0, wsStart),
    openParen: text.slice(wsStart, openIdx + 1),
    scope: text.slice(openIdx + 1, -1),
    closeParen: ")",
  };
}

interface ParsedReadGutter {
  readonly num: string;
  readonly sep: string;
  readonly code: string;
  readonly styleSep: boolean;
}

function parseReadGutter(line: string): ParsedReadGutter | null {
  const len = line.length;
  let i = 0;
  let onlySpaces = true;
  while (i < len) {
    const c = line.charCodeAt(i);
    if (c === 32) {
      i += 1;
    } else if (c === 9) {
      onlySpaces = false;
      i += 1;
    } else {
      break;
    }
  }
  const digitStart = i;
  while (i < len && isDigitCode(line.charCodeAt(i))) i += 1;
  const digitCount = i - digitStart;
  if (digitCount === 0) return null;

  // Real `read_file` gutter: six-wide `padStart` + `\t` (sanitized to two spaces `"  "`).
  if (onlySpaces && (digitStart === 0 ? digitCount >= 6 : digitStart + digitCount === 6)) {
    if (i < len && line.charCodeAt(i) === 9 /* \t */) {
      return { num: line.slice(0, i), sep: "\t", code: line.slice(i + 1), styleSep: false };
    }
    if (i + 1 < len && line.charCodeAt(i) === 32 && line.charCodeAt(i + 1) === 32) {
      return { num: line.slice(0, i), sep: "  ", code: line.slice(i + 2), styleSep: false };
    }
  }

  let j = i;
  while (j < len && (line.charCodeAt(j) === 32 || line.charCodeAt(j) === 9)) j += 1;
  if (j + 1 < len) {
    const sepCh = line.charCodeAt(j);
    const afterCh = line.charCodeAt(j + 1);
    if ((sepCh === 124 /* | */ || sepCh === 58) /* : */ && (afterCh === 32 || afterCh === 9)) {
      return {
        num: line.slice(0, i),
        sep: line.slice(i, j + 2),
        code: line.slice(j + 2),
        styleSep: true,
      };
    }
  }
  return null;
}

const EXT_TO_LANG: Readonly<Record<string, HighlightLanguage>> = {
  ts: "ts",
  tsx: "ts",
  js: "ts",
  jsx: "ts",
  mjs: "ts",
  cjs: "ts",
  mts: "ts",
  cts: "ts",
  py: "python",
  pyi: "python",
  sh: "shell",
  bash: "shell",
  zsh: "shell",
  json: "json",
  jsonc: "json",
  jsonl: "json",
  ndjson: "json",
  diff: "diff",
  patch: "diff",
};

/** Infer a syntax highlight language from a file path's extension. */
export function inferLanguageFromPath(path: string | undefined): HighlightLanguage | null {
  if (!path) return null;
  const trimmed = path.trim();
  const loc = splitPathLocation(trimmed);
  const base = loc ? loc.base : trimmed;
  const dot = base.lastIndexOf(".");
  if (dot <= 0 || dot >= base.length - 1) return null;
  const ext = base.slice(dot + 1).toLowerCase();
  return EXT_TO_LANG[ext] ?? null;
}

/** Detect whether a single trimmed line looks like JSON / JSONL without catching `[WARN]` or `[exit code: ...]`. */
export function isLikelyJsonLine(line: string): boolean {
  const s = line.trim();
  if (s.length < 2) return false;
  const c0 = s[0]!;
  if (c0 === "{") {
    const rest = s.slice(1).trimStart();
    return rest.length === 0 || rest[0] === "}" || rest[0] === '"';
  }
  if (c0 === "[") {
    const rest = s.slice(1).trimStart();
    if (rest.length === 0) return false;
    const c1 = rest[0]!;
    return (
      c1 === "]" ||
      c1 === "{" ||
      c1 === "[" ||
      c1 === '"' ||
      (c1 >= "0" && c1 <= "9") ||
      (c1 === "-" && rest[1] !== undefined && rest[1] >= "0" && rest[1] <= "9") ||
      rest.startsWith("true") ||
      rest.startsWith("false") ||
      rest.startsWith("null")
    );
  }
  if (c0 === '"') {
    let j = 1;
    while (j < s.length) {
      const code = s.charCodeAt(j);
      if (code === 92 /* \ */) {
        j += 2;
        continue;
      }
      if (code === 34 /* " */) {
        j += 1;
        while (j < s.length && (s.charCodeAt(j) === 32 || s.charCodeAt(j) === 9)) j += 1;
        return j < s.length && s.charCodeAt(j) === 58; /* : */
      }
      j += 1;
    }
    return false;
  }
  return false;
}

function extractPathFromSummary(summary: string | undefined): string | undefined {
  if (!summary) return undefined;
  const s = summary.trim();
  if (!s) return undefined;
  if (s.startsWith("{") || s.startsWith("({")) {
    const m = /"(?:file_path|filePath|path|file)"\s*:\s*"([^"]+)"/.exec(s);
    return m?.[1];
  }
  const verbMatch = PATH_VERB_RE.exec(s);
  const candidate = verbMatch ? verbMatch[3]!.trim() : s;
  const firstToken = candidate.split(/\s+/)[0];
  return firstToken && isLikelyPathToken(firstToken) ? firstToken : undefined;
}

/** Resolve the best output highlighting mode for a tool execution block. */
export function resolveToolOutputMode(
  context: ToolOutputHighlightContext,
  sampleLines?: readonly string[],
): ToolOutputHighlightMode {
  if (context.mode && context.mode !== "auto") return context.mode;
  if (context.diffMode === true) return "diff";

  const tool = context.toolName?.trim().toLowerCase() ?? "";
  if (READ_TOOL_NAMES.has(tool)) {
    const lang = inferLanguageFromPath(extractPathFromSummary(context.summary));
    if (lang) return lang;
  }

  if (sampleLines && sampleLines.length > 0) {
    let firstNonEmpty = "";
    for (let i = 0; i < Math.min(sampleLines.length, 6); i += 1) {
      const t = sampleLines[i]!.trim();
      if (t.length > 0) {
        firstNonEmpty = t;
        break;
      }
    }
    if (firstNonEmpty.length > 0 && isLikelyJsonLine(firstNonEmpty)) {
      // Pretty-printed multi-line JSON objects/arrays start with a bare `{` or `[` line.
      if (firstNonEmpty === "{" || firstNonEmpty === "[" || firstNonEmpty.startsWith('{"')) {
        return "json";
      }
    }
  }

  return "auto";
}

function stylePathWithLocation(token: string, palette: ToolHighlightPalette): string {
  const split = splitPathLocation(token);
  if (!split) return palette.path(token);
  const { base, loc } = split;
  let styledLoc = "";
  let i = 0;
  while (i < loc.length) {
    const ch = loc[i]!;
    if (ch >= "0" && ch <= "9") {
      let j = i + 1;
      while (j < loc.length && loc[j]! >= "0" && loc[j]! <= "9") j += 1;
      styledLoc += palette.number(loc.slice(i, j));
      i = j;
    } else {
      styledLoc += palette.operator(ch);
      i += 1;
    }
  }
  return `${palette.path(base)}${styledLoc}`;
}

/** Highlight a file/directory path with optional `:line:col` or `(line,col)` suffix. */
export function highlightPathText(
  rawPath: string,
  themeOrPalette: ToolThemeLike,
  options?: ToolHighlightOptions,
): string {
  const safe = options?.preSanitized ? rawPath : sanitizeAndRedactSingleLine(rawPath);
  const palette = resolveToolHighlightPalette(themeOrPalette);
  if (!palette.colorEnabled || safe.length === 0) return safe;
  if (safe.length > (options?.maxLineChars ?? MAX_HIGHLIGHT_LINE_CHARS)) return safe;
  if (isHighlightBudgetExhausted(options?.budget)) return safe;
  return stylePathWithLocation(safe, palette);
}

/** Highlight a Bash / Shell command line (commands, args, flags, env vars, strings, paths, pipes). */
export function highlightBashCommand(
  command: string,
  themeOrPalette: ToolThemeLike,
  options?: ToolHighlightOptions,
): HighlightLineResult {
  const safe = options?.preSanitized ? command : sanitizeAndRedactSingleLine(command);
  const palette = resolveToolHighlightPalette(themeOrPalette);
  return highlightCodeLine(safe, "shell", palette, "", options);
}

/** Highlight one read/list/search target inside a collapsed `ToolGroupComponent`. */
export function highlightToolTarget(
  kind: ReadOnlyToolKind,
  target: string,
  themeOrPalette: ToolThemeLike,
  options?: ToolHighlightOptions,
): string {
  const safe = options?.preSanitized ? target : sanitizeAndRedactSingleLine(target);
  const palette = resolveToolHighlightPalette(themeOrPalette);
  if (!palette.colorEnabled || safe.length === 0) return safe;
  if (safe.length > (options?.maxLineChars ?? MAX_HIGHLIGHT_LINE_CHARS)) return safe;
  if (isHighlightBudgetExhausted(options?.budget)) return safe;

  if (kind === "read" || kind === "list") {
    return stylePathWithLocation(safe, palette);
  }

  const scoped = parseSearchScoped(safe);
  if (scoped) {
    return `${palette.string(scoped.query)}${palette.operator(scoped.openParen)}${stylePathWithLocation(scoped.scope, palette)}${palette.operator(scoped.closeParen)}`;
  }
  if (isLikelyPathToken(safe)) {
    return stylePathWithLocation(safe, palette);
  }
  return palette.string(safe);
}

function highlightJsonCallSuffix(
  text: string,
  palette: ToolHighlightPalette,
  options?: ToolHighlightOptions,
): HighlightLineResult | null {
  const trimmed = text.trim();
  if (trimmed.startsWith("(") && trimmed.slice(1).trimStart().startsWith("{")) {
    const hasClose = trimmed.endsWith(")");
    const inner = hasClose ? trimmed.slice(1, -1) : trimmed.slice(1);
    const res = highlightCodeLine(inner, "json", palette, "", options);
    const open = palette.operator("(");
    const close = hasClose ? palette.operator(")") : "";
    return { ...res, line: `${open}${res.line}${close}` };
  }
  if (trimmed.startsWith("{")) {
    return highlightCodeLine(trimmed, "json", palette, "", options);
  }
  return null;
}

/**
 * Highlight `ToolHeaderParts` cleanly while keeping status and future real-time metrics
 * decoupled from the command/target syntax layer.
 */
export function highlightToolHeaderParts(
  header: ToolHeaderParts,
  item: Pick<ToolTranscriptItem, "name">,
  themeOrPalette: ToolThemeLike,
  options?: ToolHighlightOptions,
): StyledToolHeaderParts {
  const palette = resolveToolHighlightPalette(themeOrPalette);
  const primarySafe = options?.preSanitized
    ? header.primary
    : sanitizeAndRedactSingleLine(header.primary);
  const secondarySafe =
    header.secondary !== undefined
      ? options?.preSanitized
        ? header.secondary
        : sanitizeAndRedactSingleLine(header.secondary)
      : undefined;
  const commandSafe =
    header.command !== undefined
      ? options?.preSanitized
        ? header.command
        : sanitizeAndRedactSingleLine(header.command)
      : undefined;

  if (!palette.colorEnabled) {
    return {
      primary: primarySafe,
      ...(secondarySafe !== undefined ? { secondary: secondarySafe } : {}),
      ...(commandSafe !== undefined ? { command: commandSafe } : {}),
      budgetDegraded: false,
    };
  }

  let budgetDegraded = false;
  const toolName = sanitizeAndRedactSingleLine(item.name).toLowerCase();
  const lineOpts: ToolHighlightOptions = { ...options, preSanitized: true };

  if (COMMAND_TOOL_NAMES.has(toolName)) {
    let styledCommand: string | undefined;
    if (commandSafe !== undefined) {
      const cmdRes = highlightBashCommand(commandSafe, palette, lineOpts);
      styledCommand = cmdRes.line;
      budgetDegraded ||= cmdRes.budgetDegraded;
    }

    const primaryIsCommand = commandSafe !== undefined && primarySafe === commandSafe;
    let styledPrimary = primarySafe;
    if (primaryIsCommand && styledCommand !== undefined) {
      styledPrimary = styledCommand;
    } else if (toolName === "input_command") {
      const verbMatch = /^(Input|输入)(\s+)(.+)$/.exec(primarySafe);
      if (verbMatch) {
        const res = highlightBashCommand(verbMatch[3]!, palette, lineOpts);
        styledPrimary = `${verbMatch[1]!}${verbMatch[2]!}${res.line}`;
        budgetDegraded ||= res.budgetDegraded;
      }
    }

    let styledSecondary = secondarySafe;
    if (secondarySafe !== undefined) {
      if (
        commandSafe !== undefined &&
        secondarySafe === commandSafe &&
        styledCommand !== undefined
      ) {
        styledSecondary = styledCommand;
      } else {
        const secRes = highlightBashCommand(secondarySafe, palette, lineOpts);
        styledSecondary = secRes.line;
        budgetDegraded ||= secRes.budgetDegraded;
      }
    }

    return {
      primary: styledPrimary,
      ...(styledSecondary !== undefined ? { secondary: styledSecondary } : {}),
      ...(styledCommand !== undefined ? { command: styledCommand } : {}),
      budgetDegraded,
    };
  }

  const verbMatch = PATH_VERB_RE.exec(primarySafe);
  if (verbMatch) {
    const [, verb, space, arg] = verbMatch;
    const jsonRes = highlightJsonCallSuffix(arg!, palette, lineOpts);
    if (jsonRes) {
      return {
        primary: `${verb!}${space!}${jsonRes.line}`,
        ...(secondarySafe !== undefined ? { secondary: palette.muted(secondarySafe) } : {}),
        budgetDegraded: jsonRes.budgetDegraded,
      };
    }
    const kind: ReadOnlyToolKind =
      verb === "Search" || verb === "搜索"
        ? "search"
        : verb === "List" || verb === "列出"
          ? "list"
          : "read";
    const styledArg = highlightToolTarget(kind, arg!, palette, lineOpts);
    return {
      primary: `${verb!}${space!}${styledArg}`,
      ...(secondarySafe !== undefined ? { secondary: palette.muted(secondarySafe) } : {}),
      budgetDegraded: isHighlightBudgetExhausted(options?.budget),
    };
  }

  // Generic / MCP tool calls like `mcp__db__query({"sql":"SELECT 1"})`.
  const parenIdx = primarySafe.indexOf("(");
  const spaceIdx = primarySafe.indexOf(" ");
  const splitIdx =
    parenIdx > 0 && (spaceIdx < 0 || parenIdx < spaceIdx) ? parenIdx : spaceIdx > 0 ? spaceIdx : -1;
  if (splitIdx > 0) {
    const head = primarySafe.slice(0, splitIdx);
    const tail = primarySafe.slice(splitIdx);
    const jsonRes = highlightJsonCallSuffix(tail, palette, lineOpts);
    if (jsonRes) {
      const leadSpace = tail.startsWith(" ") ? " " : "";
      return {
        primary: `${palette.command(head)}${leadSpace}${jsonRes.line}`,
        ...(secondarySafe !== undefined ? { secondary: palette.muted(secondarySafe) } : {}),
        budgetDegraded: jsonRes.budgetDegraded,
      };
    }
    if (tail.startsWith(" ") && isLikelyPathToken(tail.trim())) {
      return {
        primary: `${palette.command(head)} ${highlightPathText(tail.trim(), palette, lineOpts)}`,
        ...(secondarySafe !== undefined ? { secondary: palette.muted(secondarySafe) } : {}),
        budgetDegraded: isHighlightBudgetExhausted(options?.budget),
      };
    }
  }

  return {
    primary: primarySafe,
    ...(secondarySafe !== undefined ? { secondary: palette.muted(secondarySafe) } : {}),
    budgetDegraded,
  };
}

const STRONG_PASS_WORDS = new Set(["PASS", "PASSED", "SUCCESS", "SUCCEEDED"]);
const SOFT_PASS_WORDS = new Set(["OK"]);
const STRONG_FAIL_WORDS = new Set([
  "FAIL",
  "FAILED",
  "ERROR",
  "FATAL",
  "PANIC",
  "DENIED",
  "FORBIDDEN",
  "REJECTED",
]);
const STRONG_WARN_WORDS = new Set(["WARN", "WARNING", "SKIP", "SKIPPED"]);
const SOFT_WARN_WORDS = new Set(["PENDING", "TODO"]);

const RE_OUT_BADGE =
  /\[(?:REDACTED PRIVATE KEY|REDACTED|WARN|WARNING|ERROR|FATAL|FAIL|PASS|OK|INFO)\]/y;
const RE_OUT_FLAG = /--?[A-Za-z0-9][\w-]*/y;
const BUDGET_STRIDE = 1_024;
const NUM_UNITS = [
  "KiB/s",
  "MiB/s",
  "B/s",
  "KiB",
  "MiB",
  "GiB",
  "ms",
  "µs",
  "us",
  "ns",
  "KB",
  "MB",
  "GB",
  "s",
  "m",
  "h",
  "%",
  "B",
] as const;

function matchAt(re: RegExp, text: string, idx: number): string | null {
  re.lastIndex = idx;
  return re.exec(text)?.[0] ?? null;
}

function isBoundaryPrevCode(code: number): boolean {
  return (
    code === 32 ||
    code === 9 ||
    code === 40 ||
    code === 41 ||
    code === 91 ||
    code === 93 ||
    code === 123 ||
    code === 125 ||
    code === 44 ||
    code === 58 ||
    code === 59 ||
    code === 124 ||
    code === 61 ||
    code === 47
  );
}

function isOutTokenStopCode(code: number): boolean {
  return (
    code === 32 ||
    (code >= 9 && code <= 13) ||
    code === 34 ||
    code === 39 ||
    code === 40 ||
    code === 41 ||
    code === 44 ||
    code === 59 ||
    code === 91 ||
    code === 93 ||
    code === 123 ||
    code === 124 ||
    code === 125 ||
    code === 160
  );
}

function matchErrCodeEnd(text: string, idx: number): number {
  const ch = text.charCodeAt(idx);
  if (ch === 101 /* e */) {
    if (!text.startsWith("error", idx)) return -1;
    let j = idx + 5;
    while (j < text.length && (text.charCodeAt(j) === 32 || text.charCodeAt(j) === 9)) j += 1;
    if (j === idx + 5 || !text.startsWith("TS", j)) return -1;
    let k = j + 2;
    while (k < text.length && isDigitCode(text.charCodeAt(k))) k += 1;
    return k > j + 2 ? k : -1;
  }
  if (ch >= 65 && ch <= 90) {
    if (text.startsWith("ERR_", idx)) {
      let j = idx + 4;
      while (j < text.length) {
        const c = text.charCodeAt(j);
        if ((c >= 65 && c <= 90) || isDigitCode(c) || c === 95) {
          j += 1;
        } else {
          break;
        }
      }
      if (j > idx + 4) return j;
    }
    let j = idx + 1;
    while (j < text.length) {
      const c = text.charCodeAt(j);
      if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || isDigitCode(c)) {
        j += 1;
      } else {
        break;
      }
    }
    if (j === text.length || text.charCodeAt(j) !== 95 /* _ */) {
      const len = j - idx;
      if (
        (len > 5 && text.startsWith("Error", j - 5)) ||
        (len > 9 && text.startsWith("Exception", j - 9))
      ) {
        return j;
      }
    }
  }
  return -1;
}

function matchNumberEnd(text: string, idx: number): number {
  const len = text.length;
  if (
    text.charCodeAt(idx) === 48 /* 0 */ &&
    idx + 2 < len &&
    (text.charCodeAt(idx + 1) === 120 /* x */ || text.charCodeAt(idx + 1) === 88) /* X */ &&
    isHexCode(text.charCodeAt(idx + 2))
  ) {
    let j = idx + 3;
    while (j < len && isHexCode(text.charCodeAt(j))) j += 1;
    return j;
  }
  let j = idx + 1;
  while (j < len && isDigitCode(text.charCodeAt(j))) j += 1;
  if (j + 1 < len && text.charCodeAt(j) === 46 /* . */ && isDigitCode(text.charCodeAt(j + 1))) {
    j += 2;
    while (j < len && isDigitCode(text.charCodeAt(j))) j += 1;
  }
  if (j < len) {
    const nextCode = text.charCodeAt(j);
    if (
      nextCode === 37 || // %
      nextCode === 66 || // B
      nextCode === 71 || // G
      nextCode === 75 || // K
      nextCode === 77 || // M
      nextCode === 104 || // h
      nextCode === 109 || // m
      nextCode === 110 || // n
      nextCode === 115 || // s
      nextCode === 117 || // u
      nextCode === 181 // µ
    ) {
      for (const unit of NUM_UNITS) {
        if (text.startsWith(unit, j)) {
          const end = j + unit.length;
          if (end === len || !isWordCharCode(text.charCodeAt(end))) {
            return end;
          }
        }
      }
    }
    if (isWordCharCode(nextCode)) return -1;
  }
  return j;
}

function scanQuotedOnLine(text: string, start: number, quote: string): number {
  for (let j = start + 1; j < text.length; j += text[j] === "\\" && j + 1 < text.length ? 2 : 1) {
    if (text[j] !== "\\" && text[j] === quote) return j + 1;
  }
  return -1;
}

interface ExecutionScanResult {
  readonly line: string;
  readonly matchedSemantic: boolean;
  readonly matchedFail: boolean;
  readonly budgetDegraded: boolean;
}

function scanExecutionBody(
  text: string,
  palette: ToolHighlightPalette,
  baseFn?: (s: string) => string,
  budget?: HighlightBudget,
): ExecutionScanResult {
  let i = 0;
  let out = "";
  let plainSeg = 0;
  let matchedSemantic = false;
  let matchedFail = false;
  let nextBudgetCheck = BUDGET_STRIDE;
  let nonPathTokenEnd = 0;
  let unclosedDoubleQuote = false;
  let unclosedSingleQuote = false;

  const flushPlain = (end: number): void => {
    if (end <= plainSeg) return;
    const chunk = text.slice(plainSeg, end);
    out += baseFn ? baseFn(chunk) : chunk;
    plainSeg = end;
  };

  const emit = (end: number, fn: (s: string) => string, isFail = false): void => {
    flushPlain(i);
    out += fn(text.slice(i, end));
    matchedSemantic = true;
    if (isFail) matchedFail = true;
    i = end;
    plainSeg = end;
  };

  while (i < text.length) {
    if (budget && i >= nextBudgetCheck) {
      nextBudgetCheck = i + BUDGET_STRIDE;
      if (isHighlightBudgetExhausted(budget)) {
        flushPlain(i);
        return {
          line: out + text.slice(i),
          matchedSemantic,
          matchedFail,
          budgetDegraded: true,
        };
      }
    }

    const code = text.charCodeAt(i);
    const ch = text[i]!;
    const prevCode = i > 0 ? text.charCodeAt(i - 1) : 0;
    const atBoundary = i === 0 || isBoundaryPrevCode(prevCode);

    // deslop-ignore-next-line 15 — matches test-runner stdout pass glyphs, not product copy.
    if (ch === "✓" || ch === "✔") {
      emit(i + 1, palette.pass);
      continue;
    }
    if (ch === "✗" || ch === "✘" || ch === "×") {
      emit(i + 1, palette.fail, true);
      continue;
    }

    if (code === 91 /* [ */) {
      const badge = matchAt(RE_OUT_BADGE, text, i);
      if (badge) {
        if (badge === REDACTED_TOKEN || badge === REDACTED_PEM_BLOCK) {
          emit(i + badge.length, palette.warn);
        } else if (badge === "[WARN]" || badge === "[WARNING]") {
          emit(i + badge.length, palette.warnStrong);
        } else if (badge === "[ERROR]" || badge === "[FATAL]" || badge === "[FAIL]") {
          emit(i + badge.length, palette.failStrong, true);
        } else if (badge === "[PASS]" || badge === "[OK]") {
          emit(i + badge.length, palette.passStrong);
        } else {
          emit(i + badge.length, palette.command);
        }
        continue;
      }
    }

    if (code === 34 /* " */ && !unclosedDoubleQuote) {
      const close = scanQuotedOnLine(text, i, ch);
      if (close > i + 1) {
        emit(close, palette.string);
        continue;
      }
      if (close < 0) unclosedDoubleQuote = true;
    } else if (
      code === 39 /* ' */ &&
      !unclosedSingleQuote &&
      (i === 0 || !isWordCharCode(prevCode))
    ) {
      const close = scanQuotedOnLine(text, i, ch);
      if (close > i + 1) {
        emit(close, palette.string);
        continue;
      }
      if (close < 0) unclosedSingleQuote = true;
    }

    if (atBoundary) {
      if (code === 101 /* e */ || (code >= 65 && code <= 90)) {
        const errEnd = matchErrCodeEnd(text, i);
        if (errEnd > i) {
          emit(errEnd, palette.failStrong, true);
          continue;
        }
      }

      if (code === 45 /* - */) {
        const flag = matchAt(RE_OUT_FLAG, text, i);
        const after = flag ? text[i + flag.length] : undefined;
        if (flag && (after === undefined || " \t=,);|".includes(after))) {
          emit(i + flag.length, palette.flag);
          continue;
        }
      }

      if (isDigitCode(code)) {
        const numEnd = matchNumberEnd(text, i);
        if (numEnd > i) {
          emit(numEnd, palette.number);
          continue;
        }
      }

      // Scan each delimited token span at most once (avoids O(n²) rescans across `:`, `=`, `/`).
      if (i >= nonPathTokenEnd) {
        let tokEnd = i;
        let hasPathChar = false;
        while (tokEnd < text.length) {
          const tc = text.charCodeAt(tokEnd);
          if (isOutTokenStopCode(tc)) break;
          if (tc === 47 /* / */ || tc === 46 /* . */) hasPathChar = true;
          tokEnd += 1;
        }
        if (tokEnd > i) {
          if (hasPathChar) {
            const tok = text.slice(i, tokEnd);
            if (isLikelyPathToken(tok)) {
              flushPlain(i);
              out += stylePathWithLocation(tok, palette);
              matchedSemantic = true;
              i = tokEnd;
              plainSeg = i;
              continue;
            }
          }
          nonPathTokenEnd = tokEnd;
        }
      }

      if (isWordStartCode(code)) {
        let afterIdx = i + 1;
        while (afterIdx < text.length && isWordCharCode(text.charCodeAt(afterIdx))) afterIdx += 1;
        const word = text.slice(i, afterIdx);
        const after = text[afterIdx];
        if (STRONG_PASS_WORDS.has(word)) {
          emit(afterIdx, palette.passStrong);
          continue;
        }
        if (SOFT_PASS_WORDS.has(word)) {
          emit(afterIdx, palette.pass);
          continue;
        }
        if (STRONG_FAIL_WORDS.has(word)) {
          emit(afterIdx, palette.failStrong, true);
          continue;
        }
        if (STRONG_WARN_WORDS.has(word)) {
          emit(afterIdx, palette.warnStrong);
          continue;
        }
        if (SOFT_WARN_WORDS.has(word)) {
          emit(afterIdx, palette.warn);
          continue;
        }
        const lower = word.toLowerCase();
        if (lower === "passed") {
          emit(afterIdx, palette.pass);
          continue;
        }
        if (lower === "failed") {
          emit(afterIdx, palette.fail, true);
          continue;
        }
        if (lower === "skipped" || lower === "todo") {
          emit(afterIdx, palette.warn);
          continue;
        }
        if ((lower === "error" || lower === "fatal" || lower === "panic") && after === ":") {
          emit(afterIdx + 1, palette.failStrong, true);
          continue;
        }
        if ((lower === "warn" || lower === "warning") && after === ":") {
          emit(afterIdx + 1, palette.warnStrong);
          continue;
        }
        if (
          lower === "ok" &&
          ((i === 0 && (after === " " || after === "\t")) ||
            (prevCode === 32 &&
              (text.slice(Math.max(0, i - 4), i) === "... " ||
                text.slice(Math.max(0, i - 13), i).toLowerCase() === "test result: ")))
        ) {
          emit(afterIdx, palette.pass);
          continue;
        }
        i = afterIdx;
        continue;
      }
    }

    if (code === 124 /* | */) {
      emit(i + 1, palette.operator);
      continue;
    }

    i += 1;
  }

  flushPlain(text.length);
  return { line: out, matchedSemantic, matchedFail, budgetDegraded: false };
}

function styleDiagLocation(loc: string, palette: ToolHighlightPalette): string {
  let out = "";
  let i = 0;
  while (i < loc.length) {
    const ch = loc[i]!;
    if (ch >= "0" && ch <= "9") {
      let j = i + 1;
      while (j < loc.length && loc[j]! >= "0" && loc[j]! <= "9") j += 1;
      out += palette.number(loc.slice(i, j));
      i = j;
    } else {
      out += palette.operator(ch);
      i += 1;
    }
  }
  return out;
}

function highlightCommandExitTrailer(
  safe: string,
  palette: ToolHighlightPalette,
): HighlightLineResult | null {
  const trimmed = safe.trim();
  if (EXIT_FAIL_RE.test(trimmed)) {
    return {
      line: palette.failStrong(safe),
      state: "",
      budgetDegraded: false,
      lengthBounded: false,
    };
  }
  if (EXIT_OK_RE.test(trimmed)) {
    return { line: palette.pass(safe), state: "", budgetDegraded: false, lengthBounded: false };
  }
  return null;
}

function highlightAutoOutputLine(
  safe: string,
  palette: ToolHighlightPalette,
  options?: ToolHighlightOptions,
  allowExitTrailer = true,
): HighlightLineResult {
  if (safe.length === 0) {
    return { line: "", state: "", budgetDegraded: false, lengthBounded: false };
  }
  // `auto` mode: classify each execution output line in O(n) linear time.
  if (allowExitTrailer) {
    const trailer = highlightCommandExitTrailer(safe, palette);
    if (trailer) return trailer;
  }
  const trimmed = safe.trim();
  if (TRUNCATED_MARKER_RE.test(trimmed)) {
    return { line: palette.muted(safe), state: "", budgetDegraded: false, lengthBounded: false };
  }
  if (trimmed === REDACTED_PEM_BLOCK) {
    return { line: palette.warn(safe), state: "", budgetDegraded: false, lengthBounded: false };
  }
  if (DIFF_HEADER_LINE_RE.test(safe)) {
    return {
      line: palette.diffHeader(safe),
      state: "",
      budgetDegraded: false,
      lengthBounded: false,
    };
  }
  if (DIFF_HUNK_LINE_RE.test(safe)) {
    return { line: palette.diffHunk(safe), state: "", budgetDegraded: false, lengthBounded: false };
  }
  if (isLikelyJsonLine(safe)) {
    return highlightCodeLine(safe, "json", palette, "", options);
  }
  if (SHELL_PROMPT_LINE_RE.test(safe)) {
    return highlightCodeLine(safe, "shell", palette, "", options);
  }

  const diag = DIAG_PREFIX_RE.exec(safe);
  if (diag && isLikelyPathToken(diag[2]!)) {
    const [, indent, filePath, loc, rest] = diag;
    const body = scanExecutionBody(rest!, palette, undefined, options?.budget);
    return {
      line: `${indent!}${palette.path(filePath!)}${styleDiagLocation(loc!, palette)}${body.line}`,
      state: "",
      budgetDegraded: body.budgetDegraded,
      lengthBounded: false,
    };
  }

  const scanned = scanExecutionBody(safe, palette, undefined, options?.budget);
  return {
    line: scanned.line,
    state: "",
    budgetDegraded: scanned.budgetDegraded,
    lengthBounded: false,
  };
}

/**
 * Highlight a single tool output line (expanded or streaming).
 *
 * Security-first: untrusted lines are sanitized and secret-redacted BEFORE any budget check,
 * so budget exhaustion falls back strictly to sanitized + redacted plain text.
 */
export function highlightToolOutputLine(
  line: string,
  context: ToolOutputHighlightContext,
  themeOrPalette: ToolThemeLike,
  state: HighlightLineState = "",
  options?: ToolHighlightOptions,
): HighlightLineResult {
  const preSanitized = options?.preSanitized ?? context.preSanitized ?? false;
  const safe = preSanitized ? line : sanitizeAndRedactLine(line);
  const palette = resolveToolHighlightPalette(themeOrPalette);

  if (!palette.colorEnabled || safe.length === 0) {
    return { line: safe, state: "", budgetDegraded: false, lengthBounded: false };
  }
  const maxLineChars = options?.maxLineChars ?? MAX_HIGHLIGHT_LINE_CHARS;
  if (safe.length > maxLineChars) {
    return { line: safe, state: "", budgetDegraded: false, lengthBounded: true };
  }
  if (isHighlightBudgetExhausted(options?.budget)) {
    return { line: safe, state: "", budgetDegraded: true, lengthBounded: false };
  }

  const mode = resolveToolOutputMode(context);
  if (mode === "plain") {
    return { line: safe, state: "", budgetDegraded: false, lengthBounded: false };
  }

  const normalizedTool = context.toolName?.trim().toLowerCase() ?? "";
  const isReadTool = READ_TOOL_NAMES.has(normalizedTool);
  const isCommandTool = COMMAND_TOOL_NAMES.has(normalizedTool);
  if (
    mode === "diff" ||
    mode === "json" ||
    mode === "shell" ||
    mode === "ts" ||
    mode === "python"
  ) {
    if (isCommandTool && mode === "json") {
      const trailer = highlightCommandExitTrailer(safe, palette);
      if (trailer) return trailer;
    }
    if (isReadTool) {
      const gutter = parseReadGutter(safe);
      if (gutter) {
        const codeRes = highlightCodeLine(gutter.code, mode, palette, state, options);
        const sep = gutter.styleSep ? palette.operator(gutter.sep) : gutter.sep;
        return {
          ...codeRes,
          line: `${palette.muted(gutter.num)}${sep}${codeRes.line}`,
        };
      }
    }
    return highlightCodeLine(safe, mode, palette, state, options);
  }

  if (isReadTool) {
    const gutter = parseReadGutter(safe);
    if (gutter) {
      const bodyRes = highlightAutoOutputLine(gutter.code, palette, options, false);
      const sep = gutter.styleSep ? palette.operator(gutter.sep) : gutter.sep;
      return {
        ...bodyRes,
        line: `${palette.muted(gutter.num)}${sep}${bodyRes.line}`,
      };
    }
    return highlightAutoOutputLine(safe, palette, options, false);
  }

  return highlightAutoOutputLine(safe, palette, options, true);
}

/**
 * Highlight one collapsed summary row (`diff`, `danger`, `plain`, or `dim`) while preserving
 * WCAG accessibility (text/symbol cues always remain intact) and 2ms budget fallback.
 */
export function highlightCollapsedToolRow(
  row: CollapsedToolRow,
  themeOrPalette: ToolThemeLike,
  context: ToolOutputHighlightContext = {},
  options?: ToolHighlightOptions,
): HighlightLineResult {
  const preSanitized = options?.preSanitized ?? context.preSanitized ?? false;
  const safe = preSanitized ? row.text : sanitizeAndRedactLine(row.text);
  const palette = resolveToolHighlightPalette(themeOrPalette);

  if (!palette.colorEnabled || safe.length === 0) {
    return { line: safe, state: "", budgetDegraded: false, lengthBounded: false };
  }
  const maxLineChars = options?.maxLineChars ?? MAX_HIGHLIGHT_LINE_CHARS;
  if (safe.length > maxLineChars) {
    return { line: safe, state: "", budgetDegraded: false, lengthBounded: true };
  }
  if (isHighlightBudgetExhausted(options?.budget)) {
    return { line: safe, state: "", budgetDegraded: true, lengthBounded: false };
  }

  const safeOpts: ToolHighlightOptions = { ...options, preSanitized: true };
  if (row.tone === "diff") {
    return highlightCodeLine(safe, "diff", palette, "", safeOpts);
  }
  if (row.tone === "danger") {
    const trimmed = safe.trim();
    if (EXIT_FAIL_RE.test(trimmed)) {
      return {
        line: palette.failStrong(safe),
        state: "",
        budgetDegraded: false,
        lengthBounded: false,
      };
    }
    const diag = DIAG_PREFIX_RE.exec(safe);
    if (diag && isLikelyPathToken(diag[2]!)) {
      const [, indent, filePath, loc, rest] = diag;
      const body = scanExecutionBody(rest!, palette, palette.fail, options?.budget);
      return {
        line: `${indent!}${palette.path(filePath!)}${styleDiagLocation(loc!, palette)}${body.line}`,
        state: "",
        budgetDegraded: body.budgetDegraded,
        lengthBounded: false,
      };
    }
    const scanned = scanExecutionBody(safe, palette, palette.fail, options?.budget);
    return {
      line: scanned.line,
      state: "",
      budgetDegraded: scanned.budgetDegraded,
      lengthBounded: false,
    };
  }
  if (row.tone === "plain") {
    return highlightToolOutputLine(
      safe,
      { ...context, mode: "auto", preSanitized: true },
      palette,
      "",
      safeOpts,
    );
  }

  // `dim` collapsed preview row: preserve structured semantic cues, keep prose calm & legible.
  const trimmed = safe.trim();
  if (isLikelyJsonLine(safe)) {
    return highlightCodeLine(safe, "json", palette, "", safeOpts);
  }
  if (SHELL_PROMPT_LINE_RE.test(safe)) {
    return highlightCodeLine(safe, "shell", palette, "", safeOpts);
  }
  if (EXIT_OK_RE.test(trimmed)) {
    return { line: palette.pass(safe), state: "", budgetDegraded: false, lengthBounded: false };
  }
  if (TRUNCATED_MARKER_RE.test(trimmed)) {
    return { line: palette.muted(safe), state: "", budgetDegraded: false, lengthBounded: false };
  }
  const diag = DIAG_PREFIX_RE.exec(safe);
  if (diag && isLikelyPathToken(diag[2]!)) {
    const [, indent, filePath, loc, rest] = diag;
    const body = scanExecutionBody(rest!, palette, palette.muted, options?.budget);
    return {
      line: `${indent!}${palette.path(filePath!)}${styleDiagLocation(loc!, palette)}${body.line}`,
      state: "",
      budgetDegraded: body.budgetDegraded,
      lengthBounded: false,
    };
  }
  const scanned = scanExecutionBody(safe, palette, palette.muted, options?.budget);
  return {
    line: scanned.line,
    state: "",
    budgetDegraded: scanned.budgetDegraded,
    lengthBounded: false,
  };
}
