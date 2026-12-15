/** Dependency-free linear syntax highlighter for Markdown code blocks and TUI tool streams. */

export interface SyntaxPalette {
  readonly colorEnabled: boolean;
  readonly keyword: (text: string) => string;
  readonly string: (text: string) => string;
  readonly comment: (text: string) => string;
  readonly number: (text: string) => string;
  readonly symbol: (text: string) => string;
  readonly diffHeader: (text: string) => string;
  readonly diffHunk: (text: string) => string;
  readonly diffAdd: (text: string) => string;
  readonly diffRemove: (text: string) => string;
  readonly diffContext: (text: string) => string;
  /** Optional extended roles used by shell, JSON, and tool highlighters. */
  readonly command?: (text: string) => string;
  readonly flag?: (text: string) => string;
  readonly path?: (text: string) => string;
  readonly operator?: (text: string) => string;
  readonly key?: (text: string) => string;
}

export type HighlightLanguage = "ts" | "python" | "shell" | "json" | "diff";

export type HighlightLineState = "" | "*/" | "`" | "'''" | '"""';

/** Mutable per-frame time budget shared across incremental highlighting calls. */
export interface HighlightBudget {
  readonly now: () => number;
  readonly deadlineMs: number;
  exhausted: boolean;
}

export interface HighlightLineOptions {
  readonly budget?: HighlightBudget;
  readonly maxLineChars?: number;
}

export interface HighlightBlockOptions extends HighlightLineOptions {
  readonly maxChars?: number;
  readonly maxLines?: number;
}

export interface HighlightLineResult {
  readonly line: string;
  readonly state: HighlightLineState;
  /** True when highlighting fell back to plain text because the frame budget expired. */
  readonly budgetDegraded: boolean;
  /** True when highlighting was skipped because the line exceeded `maxLineChars`. */
  readonly lengthBounded: boolean;
}

export const DEFAULT_HIGHLIGHT_BUDGET_MS = 2;
export const MAX_HIGHLIGHT_LINE_CHARS = 16_384;

const MAX_BLOCK_CHARS = 32_768;
const MAX_BLOCK_LINES = 400;
const BUDGET_CHECK_STRIDE = 1_024;

const defaultNow = (): number => performance.now();

/** Create a per-frame highlight budget (default 2ms) with optional clock injection for tests. */
export function createHighlightBudget(
  budgetMs = DEFAULT_HIGHLIGHT_BUDGET_MS,
  now: () => number = defaultNow,
): HighlightBudget {
  const start = now();
  return {
    now,
    deadlineMs: start + Math.max(0, budgetMs),
    exhausted: budgetMs <= 0,
  };
}

/** Check whether a frame highlight budget has expired, latching `exhausted` once exceeded. */
export function isHighlightBudgetExhausted(budget?: HighlightBudget): boolean {
  if (!budget) return false;
  if (budget.exhausted) return true;
  if (budget.now() >= budget.deadlineMs) {
    budget.exhausted = true;
    return true;
  }
  return false;
}

const W = (s: string): ReadonlySet<string> => new Set(s ? s.split(" ") : []);
const S = (l: string, k: string, n = "", y = "") => ({ l: W(l), k: W(k), n: W(n), y: W(y) });

const DIFF_LANGS = W("diff patch");
const JSON_LANGS = W("json jsonc jsonl ndjson");
const SHELL_LANGS = W("sh bash zsh shell shellscript cmd command");

const SPECS = {
  ts: S(
    "ts tsx typescript js jsx javascript mjs cjs mts cts",
    "as async await break case catch class const continue debugger declare default delete do else enum export extends finally for from function if implements import in infer instanceof interface is keyof let namespace new of override private protected public readonly return satisfies static super switch this throw try type typeof var void while with yield",
    "true false null undefined NaN Infinity",
    "any bigint boolean never number object string symbol unknown Array Map Omit Partial Pick Promise Readonly Record Required Set",
  ),
  python: S(
    "py python python3 pyi",
    "and as assert async await break case class continue def del elif else except finally for from global if import in is lambda match nonlocal not or pass raise return try while with yield",
    "True False None",
    "bool bytes cls dict enumerate Exception float int isinstance len list object print range self set str super tuple",
  ),
  shell: S(
    "sh bash zsh shell shellscript cmd command",
    "break case continue declare do done elif else esac eval exec exit export fi for function if in local readonly return select set shift source then time trap typeset unset until while",
  ),
};

const SHELL_FLOW_CMD_KW = W("if elif then else do time");
const SHELL_EXPECT_IN_KW = W("for case select");
const SHELL_ASSIGN_KW = W("export local readonly declare typeset");
const SHELL_WRAPPERS = W("sudo env command nohup nice exec");

const PATH_EXTENSIONS = W(
  "ts tsx js jsx mjs cjs mts cts json jsonc jsonl ndjson md mdx yaml yml toml sh bash zsh py pyi rs go c h cc cpp hpp java kt rb php sql css scss html xml svg diff patch log txt env lock csv ini cfg conf wasm",
);

const RE_NUM =
  /0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d[\d_]*)?/y;
const RE_JSON_NUM = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const RE_JSON_LIT = /(?:true|false|null)(?![\w$])/y;
const RE_PY_STR = /[rRbBfFuU]{1,2}(?=['"])/y;
const RE_ID = { ts: /[A-Za-z_$][\w$]*/y, python: /[A-Za-z_]\w*/y };
const RE_SYM = {
  ts: /@[A-Za-z_$][\w$]*/y,
  python: /@[A-Za-z_][\w.]*/y,
};
const RE_SH_VAR = /\$(?:\{[^}]*\}?|[A-Za-z_]\w*|[0-9?*@$#!-])/y;
const RE_SH_OP = /&&|\|\||\|&|;;|\d*>&\d+|\d*<&-?|\d+>>?|&>>|&>|<<<|<<|>>|[|;><(){}]/y;
const RE_SH_ENV_KEY = /[A-Za-z_]\w*(?==)/y;
const RE_SH_FLAG = /--?[A-Za-z0-9][\w-]*/y;
const RE_SH_BARE = /[^\s;|&<>()'"]+/y;
const RE_PATH_LOC = /^(.+?)(:\d+(?::\d+)?)$/;
const RE_NUMERIC_RATIO = /^\d+(?:\/\d+)+$/;
const RE_ACRONYM_OR_RATE = /^(?:[A-Z][A-Z0-9_]*\/[A-Z0-9_.]+|[A-Za-z]+\/s)$/;
const RE_DIFF_HEADER = /^(?:\+{3} |-{3} |diff --git |index [0-9a-f]+\.\.[0-9a-f]+)/;

function at(re: RegExp, s: string, i: number): string | null {
  re.lastIndex = i;
  return re.exec(s)?.[0] ?? null;
}

function scanDelim(s: string, i: number, d: string, esc: boolean): [number, boolean] {
  if (!esc) {
    const k = s.indexOf(d, i);
    return k < 0 ? [s.length, false] : [k + d.length, true];
  }
  for (let j = i; j < s.length; j += s[j] === "\\" && j + 1 < s.length ? 2 : 1) {
    if (s[j] !== "\\" && s.startsWith(d, j)) return [j + d.length, true];
  }
  return [s.length, false];
}

function shellDoubleQuoted(s: string, p: SyntaxPalette): string {
  let out = "";
  let seg = 0;
  for (let i = 0; i < s.length;) {
    const v = i > 0 && s[i] === "$" ? at(RE_SH_VAR, s, i) : null;
    if (v) {
      if (i > seg) out += p.string(s.slice(seg, i));
      out += p.symbol(v);
      i += v.length;
      seg = i;
    } else {
      i += s[i] === "\\" && i + 1 < s.length ? 2 : 1;
    }
  }
  return seg < s.length ? out + p.string(s.slice(seg)) : out;
}

/** Check whether a bare shell/output token looks like a local file path or glob. */
export function isLikelyPathToken(token: string): boolean {
  if (token.length < 2) return false;
  if (token.includes("://")) return false;
  if (token.startsWith("./") || token.startsWith("../") || token.startsWith("~/")) return true;
  if (token.startsWith("/") && token.length > 1 && !token.startsWith("//")) return true;

  const locMatch = RE_PATH_LOC.exec(token);
  const base = locMatch ? locMatch[1]! : token;
  if (base.length < 2 || RE_NUMERIC_RATIO.test(base) || RE_ACRONYM_OR_RATE.test(base)) return false;
  if (base.includes("/") && !base.startsWith("@") && !base.startsWith("-")) return true;

  const dot = base.lastIndexOf(".");
  if (dot > 0 && dot < base.length - 1) {
    const ext = base.slice(dot + 1).toLowerCase();
    if (PATH_EXTENSIONS.has(ext)) return true;
  }
  return false;
}

function stylePathToken(token: string, palette: SyntaxPalette): string {
  const pathFn = palette.path ?? palette.string;
  const locMatch = RE_PATH_LOC.exec(token);
  if (!locMatch) return pathFn(token);
  const base = locMatch[1]!;
  const loc = locMatch[2]!;
  const opFn = palette.operator;
  let styledLoc = "";
  let i = 0;
  while (i < loc.length) {
    if (loc[i] === ":") {
      styledLoc += opFn ? opFn(":") : ":";
      i += 1;
    } else {
      let j = i;
      while (j < loc.length && loc[j] !== ":") j += 1;
      styledLoc += palette.number(loc.slice(i, j));
      i = j;
    }
  }
  return `${pathFn(base)}${styledLoc}`;
}

function styleShellValue(token: string, palette: SyntaxPalette): string {
  if (token.length === 0) return "";
  if (token[0] === "$") {
    const v = at(RE_SH_VAR, token, 0);
    if (v && v.length === token.length) return palette.symbol(token);
  }
  const num = at(RE_NUM, token, 0);
  if (num && num.length === token.length) return palette.number(token);
  if (isLikelyPathToken(token)) return stylePathToken(token, palette);
  return token;
}

/** Resolve a fenced code block language tag or alias to a supported highlight language. */
export function resolveHighlightLanguage(lang: string | undefined): HighlightLanguage | null {
  const token = (lang?.trim().match(/^[^\s,{]+/)?.[0] ?? "").toLowerCase();
  if (!token) return null;
  if (DIFF_LANGS.has(token)) return "diff";
  if (JSON_LANGS.has(token)) return "json";
  if (SHELL_LANGS.has(token)) return "shell";
  if (SPECS.ts.l.has(token)) return "ts";
  if (SPECS.python.l.has(token)) return "python";
  return null;
}

function highlightDiffLine(line: string, palette: SyntaxPalette): string {
  if (RE_DIFF_HEADER.test(line)) return palette.diffHeader(line);
  if (line.startsWith("@@")) return palette.diffHunk(line);
  if (line.startsWith("+")) return palette.diffAdd(line);
  if (line.startsWith("-")) return palette.diffRemove(line);
  return palette.diffContext(line);
}

function highlightJsonLine(
  line: string,
  palette: SyntaxPalette,
  initialState: HighlightLineState,
  budget?: HighlightBudget,
): HighlightLineResult {
  const keyFn = palette.key ?? palette.symbol;
  const opFn = palette.operator;
  let state: HighlightLineState = initialState;
  let i = 0;
  let out = "";
  let nextBudgetCheck = BUDGET_CHECK_STRIDE;

  while (i < line.length) {
    if (budget && i >= nextBudgetCheck) {
      nextBudgetCheck = i + BUDGET_CHECK_STRIDE;
      if (isHighlightBudgetExhausted(budget)) {
        return { line: out + line.slice(i), state: "", budgetDegraded: true, lengthBounded: false };
      }
    }

    if (state === "*/") {
      const [end, ok] = scanDelim(line, i, "*/", false);
      out += palette.comment(line.slice(i, end));
      i = end;
      if (ok) state = "";
      continue;
    }

    const ch = line[i]!;
    if (ch === " " || ch === "\t") {
      let j = i + 1;
      while (j < line.length && (line[j] === " " || line[j] === "\t")) j += 1;
      out += line.slice(i, j);
      i = j;
      continue;
    }
    if (ch === "/" && line[i + 1] === "/") {
      out += palette.comment(line.slice(i));
      return { line: out, state, budgetDegraded: false, lengthBounded: false };
    }
    if (ch === "/" && line[i + 1] === "*") {
      const [end, ok] = scanDelim(line, i + 2, "*/", false);
      if (!ok) state = "*/";
      out += palette.comment(line.slice(i, end));
      i = end;
      continue;
    }
    if (ch === '"') {
      const [end] = scanDelim(line, i + 1, '"', true);
      let look = end;
      while (look < line.length && (line[look] === " " || line[look] === "\t")) look += 1;
      const isKey = line[look] === ":";
      out += isKey ? keyFn(line.slice(i, end)) : palette.string(line.slice(i, end));
      i = end;
      continue;
    }
    if (ch === "{" || ch === "}" || ch === "[" || ch === "]" || ch === ":" || ch === ",") {
      out += opFn ? opFn(ch) : ch;
      i += 1;
      continue;
    }
    if ((ch >= "0" && ch <= "9") || (ch === "-" && line[i + 1] !== undefined)) {
      const num = at(RE_JSON_NUM, line, i);
      if (num) {
        out += palette.number(num);
        i += num.length;
        continue;
      }
    }
    if (ch === "t" || ch === "f" || ch === "n") {
      const lit = at(RE_JSON_LIT, line, i);
      if (lit) {
        out += palette.keyword(lit);
        i += lit.length;
        continue;
      }
    }
    out += ch;
    i += 1;
  }

  return { line: out, state, budgetDegraded: false, lengthBounded: false };
}

function highlightShellLine(
  line: string,
  palette: SyntaxPalette,
  budget?: HighlightBudget,
): HighlightLineResult {
  const cmdFn = palette.command ?? palette.keyword;
  const flagFn = palette.flag ?? palette.symbol;
  const opFn = palette.operator;
  const k = SPECS.shell.k;

  let i = 0;
  let out = "";
  let cmdPos = true;
  let afterWrapper = false;
  let expectIn = false;
  let assignAllowed = false;
  let nextBudgetCheck = BUDGET_CHECK_STRIDE;

  // Optional leading whitespace + interactive `$ ` prompt prefix.
  while (i < line.length && (line[i] === " " || line[i] === "\t")) {
    out += line[i]!;
    i += 1;
  }
  if (line[i] === "$" && line[i + 1] === " ") {
    out += opFn ? opFn("$") : palette.symbol("$");
    out += " ";
    i += 2;
  }

  while (i < line.length) {
    if (budget && i >= nextBudgetCheck) {
      nextBudgetCheck = i + BUDGET_CHECK_STRIDE;
      if (isHighlightBudgetExhausted(budget)) {
        return { line: out + line.slice(i), state: "", budgetDegraded: true, lengthBounded: false };
      }
    }

    const ch = line[i]!;
    if (ch === " " || ch === "\t") {
      let j = i + 1;
      while (j < line.length && (line[j] === " " || line[j] === "\t")) j += 1;
      out += line.slice(i, j);
      i = j;
      continue;
    }

    const prev = i > 0 ? line[i - 1]! : "";
    const atBoundary = !prev || " \t;|&(!{".includes(prev);

    if (atBoundary && ch === "#") {
      out += palette.comment(line.slice(i));
      return { line: out, state: "", budgetDegraded: false, lengthBounded: false };
    }

    if (ch === "$" && line[i + 1] === "(") {
      out += opFn ? opFn("$(") : palette.symbol("$(");
      i += 2;
      cmdPos = true;
      afterWrapper = false;
      expectIn = false;
      assignAllowed = false;
      continue;
    }

    if (ch === "$" && line[i + 1] === "'") {
      const [end] = scanDelim(line, i + 2, "'", true);
      out += palette.string(line.slice(i, end));
      i = end;
      cmdPos = false;
      afterWrapper = false;
      continue;
    }

    if (ch === "'" || ch === '"') {
      const [end] = scanDelim(line, i + 1, ch, ch === '"');
      const slice = line.slice(i, end);
      out += ch === '"' ? shellDoubleQuoted(slice, palette) : palette.string(slice);
      i = end;
      cmdPos = false;
      afterWrapper = false;
      continue;
    }

    if (ch === "$" && atBoundary) {
      const v = at(RE_SH_VAR, line, i);
      if (v) {
        out += palette.symbol(v);
        i += v.length;
        cmdPos = false;
        afterWrapper = false;
        continue;
      }
    } else if (ch === "$") {
      const v = at(RE_SH_VAR, line, i);
      if (v) {
        out += palette.symbol(v);
        i += v.length;
        continue;
      }
    }

    if (ch === "!" && atBoundary && (line[i + 1] === undefined || " \t".includes(line[i + 1]!))) {
      out += opFn ? opFn("!") : palette.keyword("!");
      i += 1;
      cmdPos = true;
      afterWrapper = false;
      continue;
    }

    const op = at(RE_SH_OP, line, i);
    if (op) {
      out += opFn ? opFn(op) : op;
      i += op.length;
      if (
        op === "&&" ||
        op === "||" ||
        op === "|&" ||
        op === "|" ||
        op === ";" ||
        op === ";;" ||
        op === "(" ||
        op === "{"
      ) {
        cmdPos = true;
        afterWrapper = false;
        expectIn = false;
        assignAllowed = false;
      } else {
        cmdPos = false;
        afterWrapper = false;
      }
      continue;
    }

    // Env assignment at command position or after `export` / `local` / `readonly`.
    if (atBoundary && (cmdPos || assignAllowed)) {
      const envKey = at(RE_SH_ENV_KEY, line, i);
      if (envKey) {
        out += palette.symbol(envKey);
        out += opFn ? opFn("=") : "=";
        i += envKey.length + 1;
        const valCh = line[i];
        if (valCh === "'" || valCh === '"') {
          const [end] = scanDelim(line, i + 1, valCh, valCh === '"');
          const slice = line.slice(i, end);
          out += valCh === '"' ? shellDoubleQuoted(slice, palette) : palette.string(slice);
          i = end;
        } else {
          const val = at(RE_SH_BARE, line, i);
          if (val) {
            out += styleShellValue(val, palette);
            i += val.length;
          }
        }
        continue;
      }
    }

    // CLI flags (`-f`, `--filter`, `--max-workers=4`).
    if (atBoundary && ch === "-" && (!cmdPos || afterWrapper)) {
      const flag = at(RE_SH_FLAG, line, i);
      if (flag) {
        const afterIdx = i + flag.length;
        const nextCh = line[afterIdx];
        if (nextCh === undefined || " \t;|&)=<>".includes(nextCh)) {
          out += flagFn(flag);
          i = afterIdx;
          if (nextCh === "=") {
            out += opFn ? opFn("=") : "=";
            i += 1;
            const valCh = line[i];
            if (valCh === "'" || valCh === '"') {
              const [end] = scanDelim(line, i + 1, valCh, valCh === '"');
              const slice = line.slice(i, end);
              out += valCh === '"' ? shellDoubleQuoted(slice, palette) : palette.string(slice);
              i = end;
            } else {
              const val = at(RE_SH_BARE, line, i);
              if (val) {
                out += styleShellValue(val, palette);
                i += val.length;
              }
            }
          }
          continue;
        }
      }
    }

    const bare = at(RE_SH_BARE, line, i);
    if (bare) {
      if (expectIn && bare === "in") {
        out += palette.keyword(bare);
        expectIn = false;
        cmdPos = false;
      } else if (cmdPos) {
        if (k.has(bare)) {
          out += palette.keyword(bare);
          if (SHELL_FLOW_CMD_KW.has(bare) || SHELL_WRAPPERS.has(bare)) {
            cmdPos = true;
            afterWrapper = SHELL_WRAPPERS.has(bare);
          } else {
            cmdPos = false;
            afterWrapper = false;
            expectIn = SHELL_EXPECT_IN_KW.has(bare);
            assignAllowed = SHELL_ASSIGN_KW.has(bare);
          }
        } else {
          out += cmdFn(bare);
          if (SHELL_WRAPPERS.has(bare)) {
            cmdPos = true;
            afterWrapper = true;
          } else {
            cmdPos = false;
            afterWrapper = false;
          }
        }
      } else {
        out += styleShellValue(bare, palette);
      }
      i += bare.length;
      continue;
    }

    out += ch;
    i += 1;
  }

  return { line: out, state: "", budgetDegraded: false, lengthBounded: false };
}

function highlightTsOrPythonLine(
  line: string,
  kind: "ts" | "python",
  palette: SyntaxPalette,
  initialState: HighlightLineState,
  budget?: HighlightBudget,
): HighlightLineResult {
  const { k, n, y } = SPECS[kind];
  const isTs = kind === "ts";
  const isPy = kind === "python";
  let state: HighlightLineState = initialState;
  let i = 0;
  let out = "";
  let nextBudgetCheck = BUDGET_CHECK_STRIDE;

  const push = (text: string, fn?: (s: string) => string): void => {
    out += fn ? fn(text) : text;
    i += text.length;
  };

  while (i < line.length) {
    if (budget && i >= nextBudgetCheck) {
      nextBudgetCheck = i + BUDGET_CHECK_STRIDE;
      if (isHighlightBudgetExhausted(budget)) {
        return { line: out + line.slice(i), state: "", budgetDegraded: true, lengthBounded: false };
      }
    }

    if (state) {
      const [end, ok] = scanDelim(line, i, state, state !== "*/");
      push(line.slice(i, end), state === "*/" ? palette.comment : palette.string);
      if (ok) state = "";
      continue;
    }

    const ch = line[i]!;
    const prev = line[i - 1] ?? "";
    if (isTs && ch === "/" && line[i + 1] === "/") {
      return {
        line: out + palette.comment(line.slice(i)),
        state,
        budgetDegraded: false,
        lengthBounded: false,
      };
    }
    if (isPy && ch === "#") {
      return {
        line: out + palette.comment(line.slice(i)),
        state,
        budgetDegraded: false,
        lengthBounded: false,
      };
    }
    if (isTs && ch === "/" && line[i + 1] === "*") {
      const [end, ok] = scanDelim(line, i + 2, "*/", false);
      if (!ok) state = "*/";
      push(line.slice(i, end), palette.comment);
      continue;
    }

    const pre = isPy && !/\w/.test(prev) ? at(RE_PY_STR, line, i) : null;
    const q = pre ? i + pre.length : ch === "'" || ch === '"' || (isTs && ch === "`") ? i : -1;
    if (q >= 0) {
      const qc = line[q]!;
      const d = (isPy && line.startsWith(qc.repeat(3), q) ? qc.repeat(3) : qc) as
        "'" | '"' | "`" | "'''" | '"""';
      const [end, ok] = scanDelim(line, q + d.length, d, true);
      if (!ok && (d === "'''" || d === '"""' || d === "`")) state = d;
      push(line.slice(i, end), palette.string);
      continue;
    }

    const symOk = ch === "@" && (isTs || !prev || " \t".includes(prev));
    const tok = symOk ? at(RE_SYM[kind], line, i) : null;
    const nOk = !/[\w$]/.test(prev);
    const m = !tok && ch >= "0" && ch <= "9" && nOk ? at(RE_NUM, line, i) : null;
    const after = m ? line[i + m.length] : "";
    const suf = after && ((isTs && after === "n") || (isPy && "jJ".includes(after))) ? after : "";
    const num = m ? m + suf : null;
    const word = !tok && !num ? at(RE_ID[kind], line, i) : null;

    if (tok) push(tok, palette.symbol);
    else if (num) push(num, palette.number);
    else if (word) {
      if (prev !== "." && k.has(word)) push(word, palette.keyword);
      else if (prev !== "." && n.has(word)) push(word, palette.number);
      else push(word, prev !== "." && y.has(word) ? palette.symbol : undefined);
    } else push(ch);
  }

  return { line: out, state, budgetDegraded: false, lengthBounded: false };
}

/**
 * Highlight one already-sanitized line in linear time, honoring `palette.colorEnabled`,
 * per-line character bounds, and optional shared per-frame time budgets.
 */
export function highlightCodeLine(
  line: string,
  lang: HighlightLanguage,
  palette: SyntaxPalette,
  state: HighlightLineState = "",
  options?: HighlightLineOptions,
): HighlightLineResult {
  if (!palette.colorEnabled || line.length === 0) {
    return { line, state, budgetDegraded: false, lengthBounded: false };
  }
  const maxLineChars = options?.maxLineChars ?? MAX_HIGHLIGHT_LINE_CHARS;
  if (line.length > maxLineChars) {
    return { line, state: "", budgetDegraded: false, lengthBounded: true };
  }
  if (isHighlightBudgetExhausted(options?.budget)) {
    return { line, state: "", budgetDegraded: true, lengthBounded: false };
  }

  switch (lang) {
    case "diff":
      return {
        line: highlightDiffLine(line, palette),
        state: "",
        budgetDegraded: false,
        lengthBounded: false,
      };
    case "json":
      return highlightJsonLine(line, palette, state, options?.budget);
    case "shell":
      return highlightShellLine(line, palette, options?.budget);
    case "ts":
    case "python":
      return highlightTsOrPythonLine(line, lang, palette, state, options?.budget);
  }
}

/** Highlight a multi-line fenced code block, degrading cleanly to plain text over bounds/budget. */
export function highlightCodeBlock(
  code: string,
  lang: string | undefined,
  palette: SyntaxPalette,
  options?: HighlightBlockOptions,
): string[] {
  const lines = code.split("\n");
  const maxChars = options?.maxChars ?? MAX_BLOCK_CHARS;
  const maxLines = options?.maxLines ?? MAX_BLOCK_LINES;
  if (!palette.colorEnabled || code.length > maxChars || lines.length > maxLines) return lines;

  const resolved = resolveHighlightLanguage(lang);
  if (!resolved) return lines;

  let state: HighlightLineState = "";
  const out = new Array<string>(lines.length);
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i]!;
    if (isHighlightBudgetExhausted(options?.budget)) {
      for (let j = i; j < lines.length; j += 1) out[j] = lines[j]!;
      break;
    }
    const res = highlightCodeLine(raw, resolved, palette, state, options);
    out[i] = res.line;
    state = res.state;
  }
  return out;
}
