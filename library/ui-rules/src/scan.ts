/** Reads the files, asks every rule of the surface, and sets aside what a comment excuses. */
import { isLibrary, readable, readSource, type Source } from "./read/source.js";
import { ruleOf, rulesFor } from "./rules/index.js";
import type { Excused, Finding, ScanContext, ScanFile, ScanResult, Surface } from "./types.js";

export interface ScanOptions {
  readonly surface: Surface;
  /** Only these rules; all of the surface's when left out. */
  readonly rules?: readonly string[];
}

/** `ui-allow raw-z-index: the vendored player sets 40`; the reason runs to the comment's end. */
const ALLOW = /\bui-allow\s+([a-z][a-z-]*(?:\s*,\s*[a-z][a-z-]*)*)\s*(?::\s*([\s\S]*))?/;

/** `ui-allow: some reason`, which excuses nothing because it does not say what. */
const NAMELESS = /^(?:\/\*+|\/\/+|<!--)\s*ui-allow\s*(?::\s*([\s\S]*?))?\s*(?:\*\/|-->)?$/;

/** Which kind of comment the line above a place takes: it depends on what that line starts with. */
function commentAbove(source: Source, at: number): Finding["comment"] {
  if (source.kind === "style") return "code";
  const starts = (place: number) => {
    const from = place - source.column(place) + 1;
    return from + /^\s*/.exec(source.text.slice(from, place))![0].length;
  };
  let start = starts(at);
  // Inside a tag over several lines: the comment goes above the whole tag.
  for (let tag = tagAt(source, start); tag !== undefined; tag = tagAt(source, start)) {
    if (tag.language === "html") return "html";
    if (tag.attributes.some((a) => a.code && a.range.at <= start && start < a.range.end))
      return "code";
    if (starts(tag.at) >= start) break;
    start = starts(tag.at);
  }
  const between = source.elements.some((e) =>
    e.children.some((c) =>
      c.kind === "element"
        ? c.element.at === start
        : c.kind === "code"
          ? c.range.at - 1 === start
          : c.at <= start && start < c.at + c.text.length,
    ),
  );
  if (between && source.elements.some((e) => e.language === "jsx")) return "jsx";
  const own = tagAt(source, at + 1);
  if (own?.language === "html" || (between && source.kind === "script")) return "html";
  const inCode = source.code.some((p) => at >= p.base && at < p.base + p.code.length);
  const inSheet = source.declarations.some(
    (d) => d.rule !== null && d.at <= at && at < d.valueAt + d.value.length,
  );
  return inCode || inSheet || source.kind === "script" ? "code" : "html";
}

/** The element whose opening tag this place is inside of. */
const tagAt = (source: Source, at: number) =>
  source.elements.findLast((e) => e.at < at && at < e.open);

/** What a page computes shows as a dot run, not as the character that stands for it. */
const shown = (text: string) => text.replaceAll(/\u0000+/g, "…");

export interface Allowance {
  readonly rules: readonly string[];
  readonly reason: string;
  readonly line: number;
  /** The lines it covers. */
  readonly from: number;
  readonly to: number;
}

/** A table of values or a stylesheet rule: one thing over several lines, which one reason covers. */
const TABLE = /^\s*(?:export\s+)?const\s+[\w$]+[^=]*=\s*(?:Object\.freeze\()?[[{]\s*$/;
const STYLE_RULE = /^[^{}]*\{\s*$/;

export function allowances(source: Source): Allowance[] {
  const lines = source.text.split("\n");
  return source.comments.flatMap((comment, index) => {
    const from = source.line(comment.at);
    const nameless = NAMELESS.exec(comment.text);
    if (nameless !== null)
      return [{ rules: [""], reason: nameless[1] ?? "", line: from, from, to: from }];
    const found = ALLOW.exec(comment.text);
    if (found === null) return [];
    let to = source.line(comment.end - 1);
    let words = found[2] ?? "";
    // A comment on lines of its own is about the code that follows it.
    if (/^\s*\{?\s*$/.test(lines[from - 1]!.slice(0, source.column(comment.at) - 1))) {
      // `//` lines that follow at once carry the reason on.
      for (
        let next = source.comments[index + 1], i = index + 1;
        next !== undefined &&
        source.text.startsWith("//", next.at) &&
        source.line(next.at) === to + 1 &&
        !ALLOW.test(next.text);
        next = source.comments[++i]
      ) {
        words += ` ${next.text.replace(/^\/\/\s*/, "")}`;
        to++;
      }
      do to++;
      while (to < lines.length && /^\s*(\/\/|\/?\*|\{\/\*|<!--|\}?\s*$)/.test(lines[to - 1]!));
      // A tag over several lines is one thing: no comment fits between its attributes.
      for (const e of source.elements)
        if (
          source.line(e.at) === to &&
          /^\s*$/.test(lines[to - 1]!.slice(0, source.column(e.at) - 1))
        ) {
          to = Math.max(to, source.line(e.open - 1));
          break;
        }
      const start = lines[to - 1] ?? "";
      if ((source.kind === "style" ? STYLE_RULE : TABLE).test(start)) {
        const indent = /^\s*/.exec(start)![0];
        const last = lines.findIndex(
          (l, i) => i >= to && l.startsWith(indent) && /^[\]})]/.test(l.slice(indent.length)),
        );
        if (last !== -1) to = last + 1;
      }
    }
    const reason = words
      .replace(/(\*\/|-->)\s*$/, "")
      .replace(/\s*\n\s*\*?\s*/g, " ")
      .trim();
    return [{ rules: found[1]!.split(",").map((r) => r.trim()), reason, line: from, from, to }];
  });
}

/** Letters enough to be a reason rather than a mark: `ok`, `todo` and `x` are not. */
export const isReason = (text: string) =>
  (text.match(/[\p{L}\p{N}]/gu) ?? []).length >= (/\p{Script=Han}/u.test(text) ? 4 : 10);

/**
 * Reads the files, and once more the ones another file takes a style from: `styles.ts` is a table
 * of data until somebody writes `style={styles.card}`.
 */
function readAll(files: readonly ScanFile[]): Source[] {
  const sources = files.map((file) => readSource(file));
  const byPath = new Map(files.map((file, i) => [file.path.replace(/(\/index)?\.\w+$/, ""), i]));
  const taken = new Map<number, Map<string, string>>();
  for (const source of sources)
    for (const { from, name, property } of source.wants) {
      const parts = source.path.split("/").slice(0, -1);
      for (const step of from.split("/"))
        if (step === "..") parts.pop();
        else if (step !== ".") parts.push(step);
      const path = parts.join("/");
      const file = byPath.get(path) ?? byPath.get(path.replace(/(\/index)?\.\w+$/, ""));
      if (file === undefined) continue;
      const names = taken.get(file) ?? new Map<string, string>();
      taken.set(file, names.set(name, property));
    }
  for (const [file, names] of taken) sources[file] = readSource(files[file]!, names);
  return sources;
}

export function scan(files: readonly ScanFile[], options: ScanOptions): ScanResult {
  const { surface } = options;
  const known = files.filter((file) => readable(file.path));
  // A wrong path would otherwise look like a clean page.
  if (known.length === 0) throw new Error("No stylesheet, page or script to scan: check the path.");
  const skipped = known.filter(isLibrary).map((file) => file.path);
  for (const id of options.rules ?? [])
    if (ruleOf(id) === undefined) throw new Error(`No rule is named ${id}.`);
  const rules = rulesFor(surface).filter(
    (rule) => options.rules === undefined || options.rules.includes(rule.id),
  );

  const sources = readAll(known.filter((file) => !isLibrary(file)));
  const declared = new Set<string>();
  for (const source of sources)
    for (const d of source.declarations) if (d.property.startsWith("--")) declared.add(d.property);
  const context: ScanContext = { surface, sources, declared };

  const findings: Finding[] = [];
  const excused: (Omit<Excused, "lines"> & { lines: string[] })[] = [];
  const unused: Omit<Excused, "lines">[] = [];
  for (const source of sources) {
    const allowed = allowances(source);
    const lines = source.text.split("\n");
    const met = new Set<string>();
    for (const rule of rules) {
      const places = new Set<number>();
      for (const hit of rule.find(source, context)) {
        if (places.has(hit.at)) continue;
        places.add(hit.at);
        const line = source.line(hit.at);
        const lineText = lines[line - 1]!.replace(/\s+/g, " ").trim();
        const allowance = allowed.find(
          (a) => a.rules.includes(rule.id) && line >= a.from && line <= a.to,
        );
        if (allowance !== undefined) met.add(`${allowance.line} ${rule.id}`);
        if (allowance !== undefined && isReason(allowance.reason)) {
          const same = excused.find(
            (e) => e.path === source.path && e.rule === rule.id && e.line === allowance.line,
          );
          if (same === undefined)
            excused.push({
              rule: rule.id,
              path: source.path,
              line: allowance.line,
              reason: allowance.reason,
              lines: [lineText],
            });
          else same.lines.push(lineText);
          continue;
        }
        const found = shown(hit.found);
        findings.push({
          ...hit,
          found: allowance === undefined ? found : `${found} (its ui-allow gives no reason)`,
          ...(hit.write === undefined ? {} : { write: shown(hit.write) }),
          comment: commentAbove(source, hit.at),
          rule: rule.id,
          level: rule.level,
          path: source.path,
          line,
          lineText,
          column: source.column(hit.at),
        });
      }
    }
    for (const { rules: named, reason, line } of allowed)
      for (const id of named)
        // What is excused from the count of what is made by hand (./kit-use) is that count's business.
        if (
          !id.startsWith("hand-") &&
          (options.rules?.includes(id) ?? true) &&
          !met.has(`${line} ${id}`)
        )
          unused.push({ rule: id, path: source.path, line, reason });
  }
  findings.sort(worstFirst);
  excused.sort((a, b) => compare(a.path, b.path) || a.line - b.line);
  return { surface, files: sources.map((s) => s.path), skipped, findings, excused, unused };
}

/** The order of a message: the rule that hurts most people first, then by place. */
function worstFirst(a: Finding, b: Finding): number {
  const weight = (id: string) => ruleOf(id)!.weight;
  return weight(b.rule) - weight(a.rule) || compare(a.path, b.path) || a.at - b.at;
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
