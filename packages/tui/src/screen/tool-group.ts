import {
  stripTerminalSequences,
  truncateToWidth,
  visibleWidth,
  type Component,
} from "@earendil-works/pi-tui";
import { createHighlightBudget, type HighlightBudget } from "./markdown/highlight.js";
import { sanitizeSingleLine } from "./sanitize.js";
import { closeOpenAnsiAtLineEnd, type ScreenTheme } from "./theme.js";
import { getToolGroupCopy, type ReadOnlyToolKind } from "./tool-group-copy.js";
import {
  createToolHighlightPalette,
  highlightToolTarget,
  type ToolHighlightPalette,
} from "./tool-highlight.js";
import { sanitizeAndRedactSingleLine } from "./tool-redact.js";
import { shadeToolSurfaceBlock, toolSurfaceInnerWidth } from "./tool-surface.js";
import { normalizeToolName, stripToolPrefix } from "./tool-summary.js";
import type { ScreenLocale, ToolTranscriptItem } from "./types.js";

const HINT = "Ctrl+O";
const MAX_TARGETS = 4;
const MAX_TARGET_W = 48;
const KINDS: readonly [ReadOnlyToolKind, ReadonlySet<string>][] = [
  ["read", new Set(["read_file", "read", "view_file", "read_files", "read_text_file"])],
  ["list", new Set(["list_dir", "list_directory", "list_files", "ls", "glob", "find_files"])],
  ["search", new Set(["grep", "grep_search", "rg", "search", "search_files", "search_code"])],
];
const JSON_KEYS: Record<ReadOnlyToolKind, readonly string[]> = {
  read: ["file_path", "filePath", "path", "file"],
  list: ["pattern", "glob", "path", "dir", "directory"],
  search: ["query", "pattern", "regex", "text"],
};
const SEARCH_SCOPE_KEYS: readonly string[] = ["path", "dir"];

export interface ReadOnlyToolClassification {
  readonly kind: ReadOnlyToolKind;
  readonly origin: string;
  readonly targets: readonly string[];
}
export interface ToolGroupMember {
  readonly id: string;
  readonly version: number;
  readonly classification: ReadOnlyToolClassification;
}
interface KindBucket {
  calls: number;
  readonly seen: Set<string>;
  readonly head: string[];
}

const clip = (s: string, maxW: number, color = false): string => {
  if (visibleWidth(s) <= maxW) return color ? closeOpenAnsiAtLineEnd(s) : s;
  const out = truncateToWidth(s, maxW, "…");
  return color ? closeOpenAnsiAtLineEnd(out) : stripTerminalSequences(out);
};
const cap = (s: string) => clip(s, MAX_TARGET_W);

function scanJsonStr(src: string, start: number): { val?: string; end: number } | null {
  for (let i = start + 1; i < src.length; i += 1) {
    if (src[i] === "\\") i += 1;
    else if (src[i] === '"') {
      try {
        const v: unknown = JSON.parse(src.slice(start, i + 1));
        return { val: typeof v === "string" ? v : undefined, end: i + 1 };
      } catch {
        return { end: i + 1 };
      }
    }
  }
  return null;
}

function skipJsonVal(src: string, start: number): number {
  const ch = src[start];
  if (ch === '"') return scanJsonStr(src, start)?.end ?? src.length;
  if (ch === "{" || ch === "[") {
    for (let i = start, depth = 0; i < src.length; i += 1) {
      const c = src[i];
      if (c === '"') i = (scanJsonStr(src, i)?.end ?? src.length) - 1;
      else if (c === "{" || c === "[") depth += 1;
      else if ((c === "}" || c === "]") && --depth === 0) return i + 1;
    }
    return src.length;
  }
  let i = start;
  while (i < src.length && !",}]".includes(src[i]!)) i += 1;
  return i;
}

function parseJsonObj(src: string): Record<string, unknown> | null {
  try {
    const o: unknown = JSON.parse(src);
    return o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, unknown>) : null;
  } catch {
    // Partial-JSON fallback for truncated streaming tool previews.
  }
  const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  let i = 1;
  const skip = (extra = "") => {
    while (i < src.length && (/\s/.test(src[i]!) || (extra !== "" && src[i] === extra))) i += 1;
  };
  while (i < src.length) {
    skip(",");
    if (src[i] !== '"') break;
    const k = scanJsonStr(src, i);
    if (!k) break;
    i = k.end;
    skip();
    if (src[i] !== ":") break;
    i += 1;
    skip();
    if (src[i] === '"') {
      const v = scanJsonStr(src, i);
      if (!v) break;
      if (k.val !== undefined && v.val !== undefined) out[k.val] = v.val;
      i = v.end;
    } else if (src[i] === "[" && (k.val === "paths" || k.val === "files")) {
      const end = skipJsonVal(src, i);
      const arr: string[] = [];
      for (let j = i + 1; j < end && arr.length < 16;) {
        while (j < end && (src[j] === "," || /\s/.test(src[j]!))) j += 1;
        if (src[j] !== '"') break;
        const item = scanJsonStr(src, j);
        if (!item) break;
        if (item.val !== undefined) arr.push(item.val);
        j = item.end;
      }
      if (arr.length > 0) out[k.val] = arr;
      i = end;
    } else {
      const next = skipJsonVal(src, i);
      if (next <= i) break;
      i = next;
    }
  }
  return out;
}

function extractTargets(kind: ReadOnlyToolKind, rawName: string, raw?: string): string[] {
  const s = raw ? stripToolPrefix(rawName, sanitizeAndRedactSingleLine(raw)) : "";
  if (!s) return [];
  const parenJson = s.startsWith("(") && s.slice(1).trimStart().startsWith("{");
  const rawJson = parenJson
    ? (s.endsWith(")") && s.slice(1, -1).trimEnd().endsWith("}")
        ? s.slice(1, -1)
        : s.slice(1)
      ).trim()
    : s;
  if (!parenJson && !/^\{\s*(?:"|\})/.test(rawJson)) return [s];
  const o = parseJsonObj(rawJson);
  if (!o) return [];
  const arr =
    kind === "read"
      ? ["paths", "files"].map((k) => (Object.hasOwn(o, k) ? o[k] : undefined)).find(Array.isArray)
      : undefined;
  const multi = arr?.slice(0, 16).flatMap((v) => {
    const clean = typeof v === "string" ? sanitizeAndRedactSingleLine(v).trim() : "";
    return clean ? [clean] : [];
  });
  if (multi?.length) return multi;
  const pick = (keys: readonly string[]) => {
    for (const k of keys) {
      const v = Object.hasOwn(o, k) ? o[k] : undefined;
      const clean = typeof v === "string" ? sanitizeAndRedactSingleLine(v).trim() : "";
      if (clean) return clean;
    }
    return "";
  };
  const primary = pick(JSON_KEYS[kind]);
  if (kind === "search") {
    const scope = pick(SEARCH_SCOPE_KEYS);
    if (primary && scope) return [`${primary} (${scope})`];
    return primary ? [primary] : scope ? [scope] : [];
  }
  return primary ? [primary] : [];
}

/** Classify a completed, successful read/list/search tool item for compact grouping. */
export function classifyReadOnlyTool(
  item: Pick<ToolTranscriptItem, "name" | "summary" | "origin" | "status" | "isDiff">,
  failed: boolean,
): ReadOnlyToolClassification | null {
  if (item.status !== "done" || failed || item.isDiff === true) return null;
  const rawName = sanitizeSingleLine(item.name);
  const kind = KINDS.find(([, set]) => set.has(normalizeToolName(rawName)))?.[0];
  if (!kind) return null;
  const origin = item.origin ? sanitizeAndRedactSingleLine(item.origin) : "";
  return { kind, origin, targets: extractTargets(kind, rawName, item.summary) };
}

/** Compact cached block for adjacent same-origin successful read/list/search tool calls. */
export class ToolGroupComponent implements Component {
  private readonly theme: ScreenTheme;
  private readonly palette: ToolHighlightPalette;
  private readonly styledTargetCache = new Map<string, string>();
  private locale: ScreenLocale;
  private members: readonly ToolGroupMember[] = [];
  private buckets = new Map<ReadOnlyToolKind, KindBucket>();
  private trailingGap = true;
  private showExpandHint = true;
  private renderedExpandHint = false;
  private cachedWidth = -1;
  private cachedLines: readonly string[] | null = null;

  constructor(members: readonly ToolGroupMember[], theme: ScreenTheme, locale: ScreenLocale) {
    this.theme = theme;
    this.palette = createToolHighlightPalette(theme);
    this.locale = locale;
    this.update(members, locale);
  }

  private styleTarget(kind: ReadOnlyToolKind, target: string, budget: HighlightBudget): string {
    if (!this.palette.colorEnabled) return target;
    const key = `${kind}:${target}`;
    const cached = this.styledTargetCache.get(key);
    if (cached !== undefined) return cached;
    const styled = highlightToolTarget(kind, target, this.palette, {
      budget,
      preSanitized: true,
    });
    if (!budget.exhausted && this.styledTargetCache.size < 64) {
      this.styledTargetCache.set(key, styled);
    }
    return styled;
  }

  private ingest({ classification: { kind, targets } }: ToolGroupMember): void {
    let bucket = this.buckets.get(kind);
    if (!bucket) this.buckets.set(kind, (bucket = { calls: 0, seen: new Set(), head: [] }));
    bucket.calls += 1;
    for (const t of targets) {
      if (bucket.seen.has(t)) continue;
      bucket.seen.add(t);
      if (bucket.head.length < MAX_TARGETS) bucket.head.push(cap(t));
    }
  }

  update(members: readonly ToolGroupMember[], locale: ScreenLocale): void {
    const prev = this.members;
    const same =
      this.locale === locale &&
      members.length >= prev.length &&
      prev.every((p, i) => p.id === members[i]!.id && p.version === members[i]!.version);
    if (same && members.length === prev.length) return;
    this.members = [...members];
    this.cachedLines = null;
    const start = same && prev.length > 0 ? prev.length : 0;
    if (start === 0) {
      this.locale = locale;
      this.buckets.clear();
      this.styledTargetCache.clear();
    }
    for (let i = start; i < members.length; i += 1) this.ingest(members[i]!);
  }

  setTrailingGap(gap: boolean): void {
    if (this.trailingGap !== gap) this.invalidate();
    this.trailingGap = gap;
  }

  setShowExpandHint(show: boolean): void {
    if (this.showExpandHint !== show) this.invalidate();
    this.showExpandHint = show;
  }

  invalidate(): void {
    this.cachedLines = null;
  }

  didRenderExpandHint(width: number): boolean {
    this.render(width);
    return this.renderedExpandHint;
  }

  render(width: number): readonly string[] {
    if (this.cachedLines && this.cachedWidth === width) return this.cachedLines;
    this.cachedWidth = width;
    const w = Math.max(1, width);
    const innerW = toolSurfaceInnerWidth(w);
    const copy = getToolGroupCopy(this.locale);
    const orig = this.members[0]?.classification.origin ?? "";
    const origPrefix = orig ? `${this.theme.dim(`[${orig}]`)} ` : "";
    const hint = this.showExpandHint ? `  ${this.theme.dim(HINT)}` : "";
    const entries = [...this.buckets];
    const c = this.theme.colorEnabled;
    const budget = createHighlightBudget();
    let showedHint = false;
    const textRow = (text: string, h: string) => {
      if (h && visibleWidth(`${text}${h}`) <= innerW) {
        showedHint = true;
        return `${text}${h}`;
      }
      return clip(text, innerW, c);
    };
    const targetRow = (
      kind: ReadOnlyToolKind,
      prefix: string,
      b: KindBucket,
      rowHint: string,
    ): string => {
      const avail = innerW - visibleWidth(prefix);
      if (avail <= 0) return clip(prefix.trimEnd(), innerW, c);
      const fmtPlain = (items: readonly string[], more: number) =>
        more > 0
          ? `${items.join(copy.targetSeparator)}${copy.moreSuffix(more)}`
          : items.join(copy.targetSeparator);
      const fmtStyled = (items: readonly string[], more: number) => {
        const body = items
          .map((item) => this.styleTarget(kind, item, budget))
          .join(copy.targetSeparator);
        return more > 0 ? `${body}${this.theme.dim(copy.moreSuffix(more))}` : body;
      };
      const fit = (
        maxW: number,
        minClip: number,
      ): { readonly items: readonly string[]; readonly more: number } | null => {
        for (let n = b.head.length; n >= 1; n -= 1) {
          const items = b.head.slice(0, n);
          const more = b.seen.size - n;
          if (visibleWidth(fmtPlain(items, more)) <= maxW) return { items, more };
        }
        const room = maxW - (b.seen.size > 1 ? visibleWidth(copy.moreSuffix(b.seen.size - 1)) : 0);
        return room < minClip ? null : { items: [clip(b.head[0]!, room)], more: b.seen.size - 1 };
      };
      const fittedWithHint = rowHint ? fit(avail - visibleWidth(rowHint), 6) : null;
      if (fittedWithHint) showedHint = true;
      const body = fittedWithHint
        ? `${fmtStyled(fittedWithHint.items, fittedWithHint.more)}${rowHint}`
        : (() => {
            const fitted = fit(avail, 2);
            return fitted
              ? fmtStyled(fitted.items, fitted.more)
              : this.styleTarget(kind, clip(b.head[0]!, avail), budget);
          })();
      return clip(`${prefix}${body}`, innerW, c);
    };

    const counts = entries.map(([k, b]) => copy.countLabel(k, b.calls)).join(copy.countSeparator);
    const innerLines = entries.some(([, b]) => b.head.length > 0)
      ? entries.map(([kind, b], i) => {
          const lead = i === 0 ? origPrefix : "";
          const rowHint = i === 0 ? hint : "";
          if (b.head.length > 0) {
            const verb =
              i === 0 ? this.theme.bold(copy.rowVerb(kind)) : this.theme.dim(copy.rowVerb(kind));
            return targetRow(kind, `${lead}${verb} `, b, rowHint);
          }
          const label = copy.countLabel(kind, b.calls);
          const text =
            i === 0
              ? `${lead}${this.theme.bold(copy.headerPrefix)} ${label}`
              : this.theme.dim(label);
          return textRow(text, rowHint);
        })
      : [
          textRow(
            `${origPrefix}${this.theme.bold(copy.headerPrefix)}${counts ? ` ${counts}` : ""}`,
            hint,
          ),
        ];
    this.renderedExpandHint = showedHint;
    const lines = shadeToolSurfaceBlock(innerLines, w, "ok", this.theme);
    if (this.trailingGap) lines.push("");
    return (this.cachedLines = lines);
  }
}
