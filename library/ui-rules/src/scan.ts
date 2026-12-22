/** Reads the files, asks every rule of the surface, and sets aside what a comment excuses. */
import { leftOut, readable, readSource, type Source } from "./read/source.js";
import { ruleOf, rulesFor, SWITCHES, type Switches } from "./rules/index.js";
import type {
  Excused,
  Finding,
  ScanContext,
  ScanFile,
  ScanResult,
  Skipped,
  Surface,
} from "./types.js";

export interface ScanOptions {
  readonly surface: Surface;
  /** Only these rules; all of the surface's when left out. */
  readonly rules?: readonly string[];
  /** Which rules are taken back; the table in ./rules/switches.ts when left out. */
  readonly switches?: Switches;
}

/** A scan that was given nothing it can read: a wrong path would otherwise look like a clean page. */
export class NothingScanned extends Error {
  constructor(given: number) {
    super(
      given === 0
        ? "No files to scan: check the path."
        : `None of the ${given} files given is a stylesheet, a page or a script: check the path.`,
    );
    this.name = "NothingScanned";
  }
}

/**
 * Which kind of workbench page these files make. The components of a TSX page come with their own
 * stylesheet; a page that asks for the plain one, `/workbench-ui.css`, has its variables too.
 */
export function pageSurface(files: readonly ScanFile[]): "app-tsx" | "app-plain" {
  const plain = files.some(
    (f) => /\.(css|html?)$/.test(f.path) && f.text.includes("/workbench-ui.css"),
  );
  return !plain && files.some((f) => f.path.endsWith(".tsx")) ? "app-tsx" : "app-plain";
}

/** `ui-allow raw-z-index: the vendored player sets 40`; the reason runs to the comment's end. */
const ALLOW = /\bui-allow\s+([a-z][a-z-]*(?:\s*,\s*[a-z][a-z-]*)*)\s*(?::\s*([\s\S]*))?/;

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

interface Allowance {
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

function allowances(source: Source): Allowance[] {
  const lines = source.text.split("\n");
  return source.comments.flatMap((comment, index) => {
    const found = ALLOW.exec(comment.text);
    if (found === null) return [];
    const from = source.line(comment.at);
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
const isReason = (text: string) =>
  (text.match(/[\p{L}\p{N}]/gu) ?? []).length >= (/\p{Script=Han}/u.test(text) ? 4 : 10);

/**
 * Reads the files, and once more the ones another file takes a style from: `styles.ts` is a table
 * of data until somebody writes `style={styles.card}`.
 */
function* readAll(files: readonly ScanFile[]): Generator<void, Source[]> {
  const sources: Source[] = [];
  for (const file of files) {
    sources.push(readSource(file));
    yield;
  }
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
  for (const [file, names] of taken) {
    sources[file] = readSource(files[file]!, names);
    yield;
  }
  return sources;
}

export function scan(files: readonly ScanFile[], options: ScanOptions): ScanResult {
  const steps = scanning(files, options);
  for (;;) {
    const step = steps.next();
    if (step.done === true) return step.value;
  }
}

/** How long a scan in the background holds on to the thread before it lets others have it. */
const SLICE_MS = 8;

/**
 * The same scan for a process with other work on its hands: it hands the thread back after every
 * few milliseconds, at the next file or rule. Null when `signal` stopped it.
 */
export async function scanAside(
  files: readonly ScanFile[],
  options: ScanOptions & { readonly signal?: AbortSignal },
): Promise<ScanResult | null> {
  const steps = scanning(files, options);
  for (;;) {
    await new Promise((resolve) => setImmediate(resolve));
    if (options.signal?.aborted === true) return null;
    const until = performance.now() + SLICE_MS;
    do {
      const step = steps.next();
      if (step.done === true) return step.value;
    } while (performance.now() < until);
  }
}

/** A scan in steps, each one file read or one rule asked about one file. */
function* scanning(files: readonly ScanFile[], options: ScanOptions): Generator<void, ScanResult> {
  const { surface, switches = SWITCHES } = options;
  const known = files.filter((file) => readable(file.path));
  if (known.length === 0) throw new NothingScanned(files.length);
  const skipped: Skipped[] = [];
  const wanted = known.filter((file) => {
    const why = leftOut(file);
    if (why !== null) skipped.push({ path: file.path, why });
    return why === null;
  });
  for (const id of options.rules ?? [])
    if (ruleOf(id) === undefined) throw new Error(`No rule is named ${id}.`);
  const rules = rulesFor(surface, switches).filter(
    (rule) => options.rules === undefined || options.rules.includes(rule.id),
  );

  const sources = yield* readAll(wanted);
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
      const places = new Set<string>();
      for (const hit of rule.find(source, context)) {
        const place = `${hit.at}`;
        if (places.has(place)) continue;
        places.add(place);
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
      yield;
    }
    for (const { rules: named, reason, line } of allowed)
      for (const id of named)
        if (
          (options.rules?.includes(id) ?? true) &&
          switches[id] !== "off" &&
          !met.has(`${line} ${id}`)
        )
          unused.push({ rule: id, path: source.path, line, reason });
  }
  findings.sort(worstFirst);
  excused.sort((a, b) => compare(a.path, b.path) || a.line - b.line);
  return { surface, files: sources.map((s) => s.path), skipped, findings, excused, unused };
}

/** The order of a message: the rule that hurts most people first, then by place. */
export function worstFirst(a: Finding, b: Finding): number {
  const weight = (id: string) => ruleOf(id)!.weight;
  return weight(b.rule) - weight(a.rule) || compare(a.path, b.path) || a.at - b.at;
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
