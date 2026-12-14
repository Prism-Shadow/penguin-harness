/** Dependency-free linear syntax highlighter for fenced Markdown code blocks. */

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
}

const MAX_CHARS = 32_768;
const MAX_LINES = 400;
const W = (s: string): ReadonlySet<string> => new Set(s ? s.split(" ") : []);
const S = (l: string, k: string, n = "", y = "") => ({ l: W(l), k: W(k), n: W(n), y: W(y) });
const DIFF_LANGS = W("diff patch");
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
    "sh bash zsh shell shellscript",
    "break case continue declare do done elif else esac eval exec exit export fi for function if in local readonly return select set shift source then time trap typeset unset until while",
  ),
};

const RE_NUM =
  /0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d[\d_]*)?/y;
const RE_PY_STR = /[rRbBfFuU]{1,2}(?=['"])/y;
const RE_ID = { ts: /[A-Za-z_$][\w$]*/y, python: /[A-Za-z_]\w*/y, shell: /[A-Za-z_][\w-]*/y };
const RE_SYM = {
  ts: /@[A-Za-z_$][\w$]*/y,
  python: /@[A-Za-z_][\w.]*/y,
  shell: /\$(?:\{[^}]*\}?|[A-Za-z_]\w*|[0-9?*@$#!-])|-[A-Za-z0-9-][\w-]*/y,
};

function at(re: RegExp, s: string, i: number): string | null {
  re.lastIndex = i;
  return re.exec(s)?.[0] ?? null;
}

function scanDelim(s: string, i: number, d: string, esc: boolean): [number, boolean] {
  if (!esc) {
    const k = s.indexOf(d, i);
    return k < 0 ? [s.length, false] : [k + d.length, true];
  }
  for (let j = i; j < s.length; j += s[j] === "\\" && j + 1 < s.length ? 2 : 1)
    if (s[j] !== "\\" && s.startsWith(d, j)) return [j + d.length, true];
  return [s.length, false];
}

function shellStr(s: string, p: SyntaxPalette): string {
  let out = "";
  let seg = 0;
  for (let i = 0; i < s.length;) {
    const v = i > 0 && s[i] === "$" ? at(RE_SYM.shell, s, i) : null;
    if (v) {
      if (i > seg) out += p.string(s.slice(seg, i));
      out += p.symbol(v);
      i += v.length;
      seg = i;
    } else i += s[i] === "\\" && i + 1 < s.length ? 2 : 1;
  }
  return seg < s.length ? out + p.string(s.slice(seg)) : out;
}

export function highlightCodeBlock(
  code: string,
  lang: string | undefined,
  palette: SyntaxPalette,
): string[] {
  const lines = code.split("\n");
  if (!palette.colorEnabled || code.length > MAX_CHARS || lines.length > MAX_LINES) return lines;
  const token = (lang?.trim().match(/^[^\s,{]+/)?.[0] ?? "").toLowerCase();
  if (DIFF_LANGS.has(token)) {
    return lines.map((l) => {
      if (/^(?:\+{3}|-{3}|diff --git)/.test(l)) return palette.diffHeader(l);
      if (l.startsWith("@@")) return palette.diffHunk(l);
      if (l.startsWith("+")) return palette.diffAdd(l);
      if (l.startsWith("-")) return palette.diffRemove(l);
      return palette.diffContext(l);
    });
  }
  const kind = (["ts", "python", "shell"] as const).find((id) => SPECS[id].l.has(token));
  if (!kind) return lines;
  const { k, n, y } = SPECS[kind];
  const isTs = kind === "ts";
  const isPy = kind === "python";
  const isSh = kind === "shell";
  let state = "";
  return lines.map((line) => {
    let i = 0;
    let out = "";
    const push = (text: string, fn?: (s: string) => string): void => {
      out += fn ? fn(text) : text;
      i += text.length;
    };
    while (i < line.length) {
      if (state) {
        const [end, ok] = scanDelim(line, i, state, state !== "*/");
        push(line.slice(i, end), state === "*/" ? palette.comment : palette.string);
        if (ok) state = "";
        continue;
      }
      const ch = line[i]!;
      const prev = line[i - 1] ?? "";
      const shBound = !prev || " \t;|&(!".includes(prev);
      if (isTs && ch === "/" && line[i + 1] === "/") return out + palette.comment(line.slice(i));
      if ((isPy || (isSh && shBound)) && ch === "#") return out + palette.comment(line.slice(i));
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
        const d = isPy && line.startsWith(qc.repeat(3), q) ? qc.repeat(3) : qc;
        const [end, ok] = scanDelim(line, q + d.length, d, !(isSh && qc === "'"));
        if (!ok && (d.length === 3 || d === "`")) state = d;
        push(line.slice(i, end), isSh && qc === '"' ? (s) => shellStr(s, palette) : palette.string);
        continue;
      }
      const symOk = isSh
        ? ch === "$" || (ch === "-" && i > 0 && " \t".includes(prev))
        : ch === "@" && (isTs || !prev || " \t".includes(prev));
      const tok = symOk ? at(RE_SYM[kind], line, i) : null;
      const nOk = isSh ? !prev || " \t=:".includes(prev) : !/[\w$]/.test(prev);
      const m = !tok && ch >= "0" && ch <= "9" && nOk ? at(RE_NUM, line, i) : null;
      const after = m ? line[i + m.length] : "";
      const suf = after && ((isTs && after === "n") || (isPy && "jJ".includes(after))) ? after : "";
      const num = m && (!isSh || !after || " \t;|&),".includes(after)) ? m + suf : null;
      const word = !tok && !num && (!isSh || shBound) ? at(RE_ID[kind], line, i) : null;
      if (tok) push(tok, palette.symbol);
      else if (num) push(num, palette.number);
      else if (word) {
        const next = line[i + word.length];
        const shKw = isSh && k.has(word) && (!next || " \t;|&)".includes(next));
        if (isSh && next === "=" && !word.includes("-")) push(word, palette.symbol);
        else if (shKw || (!isSh && prev !== "." && k.has(word))) push(word, palette.keyword);
        else if (!isSh && prev !== "." && n.has(word)) push(word, palette.number);
        else push(word, !isSh && prev !== "." && y.has(word) ? palette.symbol : undefined);
      } else push(ch);
    }
    return out;
  });
}
