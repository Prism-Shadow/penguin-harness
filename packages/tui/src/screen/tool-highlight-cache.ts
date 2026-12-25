import {
  createHighlightBudget,
  DEFAULT_HIGHLIGHT_BUDGET_MS,
  isHighlightBudgetExhausted,
  MAX_HIGHLIGHT_LINE_CHARS,
  type HighlightBudget,
  type HighlightLineState,
} from "./markdown/highlight.js";
import { sanitizeMultiline } from "./sanitize.js";
import {
  highlightToolOutputLine,
  resolveToolHighlightPalette,
  resolveToolOutputMode,
  type ToolOutputHighlightContext,
  type ToolOutputHighlightMode,
  type ToolThemeLike,
} from "./tool-highlight.js";
import {
  boundLineLength,
  MAX_RAW_TOOL_LINE_CHARS,
  MAX_STORED_TOOL_LINE_CHARS,
  REDACTED_PEM_BLOCK,
  redactSanitizedLine,
} from "./tool-redact.js";

/** Inclusive-start, exclusive-end viewport line window within a tool's output lines. */
export interface VisibleWindowRange {
  readonly start: number;
  readonly end: number;
}

/** Diagnostic counts returned per incremental highlight pass (useful for profiling and tests). */
export interface HighlightWindowStats {
  readonly visibleCount: number;
  readonly cacheHits: number;
  readonly highlightedCount: number;
  readonly budgetDegradedCount: number;
  readonly lengthBoundedCount: number;
}

/** Highlighted lines for the requested visible viewport window plus cache/budget telemetry. */
export interface HighlightWindowResult {
  readonly lines: readonly string[];
  readonly start: number;
  readonly end: number;
  readonly mode: ToolOutputHighlightMode;
  readonly stats: HighlightWindowStats;
}

export interface ToolOutputHighlightCacheOptions {
  /** Maximum entries retained in the sliding-window deduplication map (defaults to 1024). */
  readonly maxLruEntries?: number;
  /** Maximum characters highlighted on a single line before plain-text bounding (defaults to 16384). */
  readonly maxLineChars?: number;
}

interface CachedLineSlot {
  readonly raw: string;
  readonly stateIn: HighlightLineState;
  readonly stateOut: HighlightLineState;
  readonly styled: string;
}

const DEFAULT_MAX_LRU_ENTRIES = 1_024;
const DEFAULT_MAX_SLOT_ENTRIES = 2_048;
const DEFAULT_POOL_MAX_TOOLS = 64;

const PEM_BEGIN_RE = /-----BEGIN [A-Z0-9 ]{0,64}PRIVATE KEY-----/i;
const PEM_MARKER_RE =
  /-----BEGIN [A-Z0-9 ]{0,64}PRIVATE KEY-----|-----END [A-Z0-9 ]{0,64}PRIVATE KEY-----/gi;
const NEEDS_SANITIZE_RE = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/;
const HAS_STRIPPED_CTRL_RE =
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/;
const READ_TOOL_NAMES = new Set(["read_file", "read", "view_file", "read_text_file", "read_files"]);
const READ_GUTTER_RE = /^([ \t]*\d+)([ \t]*[|:][ \t])(.*)$/;

type StatefulHighlightMode = "ts" | "python" | "json";

function isStatefulMode(mode: ToolOutputHighlightMode): mode is StatefulHighlightMode {
  return mode === "ts" || mode === "python" || mode === "json";
}

function sanitizeBoundedLine(line: string): string {
  if (line.length === 0) return "";
  if (line.length <= MAX_STORED_TOOL_LINE_CHARS && !NEEDS_SANITIZE_RE.test(line)) {
    return line;
  }
  const rawBounded =
    line.length > MAX_RAW_TOOL_LINE_CHARS ? line.slice(0, MAX_RAW_TOOL_LINE_CHARS) : line;
  return boundLineLength(sanitizeMultiline(rawBounded), MAX_STORED_TOOL_LINE_CHARS);
}

function advancePemState(rawLine: string, inPem: boolean): boolean {
  if (rawLine.length === 0 || !rawLine.includes("-")) return inPem;
  if (!HAS_STRIPPED_CTRL_RE.test(rawLine) && !rawLine.includes("-----")) return inPem;
  const clean = sanitizeBoundedLine(rawLine);
  if (!clean.includes("-----")) return inPem;
  PEM_MARKER_RE.lastIndex = 0;
  let active = inPem;
  let match: RegExpExecArray | null;
  while ((match = PEM_MARKER_RE.exec(clean)) !== null) {
    const ch5 = match[0].charCodeAt(5);
    const isBegin = ch5 === 66 || ch5 === 98;
    if (!active && isBegin) active = true;
    else if (active && !isBegin) active = false;
  }
  return active;
}

function sanitizeAndRedactPemLine(
  rawLine: string,
  inPem: boolean,
): { readonly safe: string; readonly inPem: boolean } {
  const clean = sanitizeBoundedLine(rawLine);
  if (!inPem && (clean.length === 0 || !clean.includes("-----") || !PEM_BEGIN_RE.test(clean))) {
    return { safe: redactSanitizedLine(clean), inPem: false };
  }

  PEM_MARKER_RE.lastIndex = 0;
  let active = inPem;
  let plainStart = 0;
  let out = "";
  let match: RegExpExecArray | null;

  while ((match = PEM_MARKER_RE.exec(clean)) !== null) {
    const ch5 = match[0].charCodeAt(5);
    const isBegin = ch5 === 66 || ch5 === 98;
    if (!active && isBegin) {
      if (match.index > plainStart) {
        out += redactSanitizedLine(clean.slice(plainStart, match.index));
      }
      active = true;
      plainStart = match.index;
    } else if (active && !isBegin) {
      out += REDACTED_PEM_BLOCK;
      active = false;
      plainStart = match.index + match[0].length;
    }
  }

  if (active) {
    out += REDACTED_PEM_BLOCK;
  } else if (plainStart < clean.length) {
    out += redactSanitizedLine(clean.slice(plainStart));
  }

  return { safe: out, inPem: active };
}

function scanEscapedDelim(line: string, start: number, delim: string): [number, boolean] {
  for (let j = start; j < line.length; j += line[j] === "\\" && j + 1 < line.length ? 2 : 1) {
    if (line[j] !== "\\" && line.startsWith(delim, j)) return [j + delim.length, true];
  }
  return [line.length, false];
}

function advanceHighlightLineState(
  safe: string,
  mode: StatefulHighlightMode,
  initialState: HighlightLineState,
  maxLineChars: number,
  isReadTool: boolean,
): HighlightLineState {
  if (safe.length === 0 || safe.length > maxLineChars) return "";

  let line = safe;
  if ((mode === "ts" || mode === "python") && isReadTool) {
    const gutter = READ_GUTTER_RE.exec(safe);
    if (gutter) {
      line = gutter[3]!;
      if (line.length === 0) return initialState;
    }
  }

  let state: HighlightLineState = initialState;
  if (mode === "json") {
    if (state === "" && !line.includes("/*")) return "";
    if (state === "*/" && !line.includes("*/")) return "*/";
    let i = 0;
    while (i < line.length) {
      if (state === "*/") {
        const k = line.indexOf("*/", i);
        if (k < 0) return "*/";
        i = k + 2;
        state = "";
        continue;
      }
      const ch = line[i]!;
      if (ch === "/" && line[i + 1] === "/") return "";
      if (ch === "/" && line[i + 1] === "*") {
        const k = line.indexOf("*/", i + 2);
        if (k < 0) return "*/";
        i = k + 2;
        continue;
      }
      if (ch === '"') {
        i = scanEscapedDelim(line, i + 1, '"')[0];
        continue;
      }
      i += 1;
    }
    return state;
  }

  if (mode === "ts") {
    if (state === "" && !line.includes("/*") && !line.includes("`")) return "";
    if (state !== "" && !line.includes(state)) return state;
    let i = 0;
    while (i < line.length) {
      if (state !== "") {
        if (state === "*/") {
          const k = line.indexOf("*/", i);
          if (k < 0) return "*/";
          i = k + 2;
          state = "";
        } else {
          const [end, ok] = scanEscapedDelim(line, i, state);
          i = end;
          if (ok) state = "";
        }
        continue;
      }
      const ch = line[i]!;
      if (ch === "/" && line[i + 1] === "/") return "";
      if (ch === "/" && line[i + 1] === "*") {
        const k = line.indexOf("*/", i + 2);
        if (k < 0) return "*/";
        i = k + 2;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === "`") {
        const [end, ok] = scanEscapedDelim(line, i + 1, ch);
        if (!ok && ch === "`") return "`";
        i = end;
        continue;
      }
      i += 1;
    }
    return state;
  }

  // Python stateful scan (triple-quoted strings).
  if (state === "" && !line.includes("'''") && !line.includes('"""')) return "";
  if (state !== "" && !line.includes(state)) return state;
  let i = 0;
  while (i < line.length) {
    if (state !== "") {
      const [end, ok] = scanEscapedDelim(line, i, state);
      i = end;
      if (ok) state = "";
      continue;
    }
    const ch = line[i]!;
    if (ch === "#") return "";
    if (ch === "'" || ch === '"') {
      const delim = line.startsWith(ch.repeat(3), i) ? ch.repeat(3) : ch;
      const [end, ok] = scanEscapedDelim(line, i + delim.length, delim);
      if (!ok && (delim === "'''" || delim === '"""')) return delim;
      i = end;
      continue;
    }
    i += 1;
  }
  return state;
}

/**
 * Incremental visible-window highlight cache for a single tool stream (expanded or collapsed).
 *
 * - Only highlights changed lines inside the visible `[start, end)` window.
 * - O(1) positional cache hits on append-only streams AND O(1) bounded LRU hits when a
 *   ring-buffered output array shifts indices at capacity.
 * - Enforces a shared per-frame `HighlightBudget` (default 2ms): expired frames fall back to
 *   sanitized + redacted plain text without poisoning the cache for subsequent frames.
 */
export class ToolOutputHighlightCache {
  private readonly maxLruEntries: number;
  private readonly maxSlotEntries: number;
  private readonly maxLineChars: number;
  private paletteKey = "";
  private modeKey = "";
  private lastLineCount = 0;
  private readonly slots = new Map<number, CachedLineSlot>();
  private readonly statelessLru = new Map<string, string>();

  constructor(options: ToolOutputHighlightCacheOptions = {}) {
    this.maxLruEntries = Math.max(16, options.maxLruEntries ?? DEFAULT_MAX_LRU_ENTRIES);
    this.maxSlotEntries = Math.max(64, this.maxLruEntries * 2, DEFAULT_MAX_SLOT_ENTRIES);
    this.maxLineChars = Math.max(128, options.maxLineChars ?? MAX_HIGHLIGHT_LINE_CHARS);
  }

  /** Clear all cached highlighted lines and sliding-window entries. */
  invalidate(): void {
    this.paletteKey = "";
    this.modeKey = "";
    this.lastLineCount = 0;
    this.slots.clear();
    this.statelessLru.clear();
  }

  private setSlot(index: number, slot: CachedLineSlot): void {
    if (this.slots.has(index)) {
      this.slots.set(index, slot);
      return;
    }
    if (this.slots.size >= this.maxSlotEntries) {
      const oldest = this.slots.keys().next().value;
      if (oldest !== undefined) this.slots.delete(oldest);
    }
    this.slots.set(index, slot);
  }

  private rememberLru(raw: string, styled: string): void {
    if (this.statelessLru.has(raw)) {
      this.statelessLru.delete(raw);
    } else if (this.statelessLru.size >= this.maxLruEntries) {
      const oldest = this.statelessLru.keys().next().value;
      if (oldest !== undefined) this.statelessLru.delete(oldest);
    }
    this.statelessLru.set(raw, styled);
  }

  private lookupLru(raw: string): string | undefined {
    const hit = this.statelessLru.get(raw);
    if (hit === undefined) return undefined;
    // Refresh recency in O(1).
    this.statelessLru.delete(raw);
    this.statelessLru.set(raw, hit);
    return hit;
  }

  /**
   * Highlight only changed lines inside `range` (`[start, end)`), reusing cached results for
   * unchanged lines and degrading remaining lines to sanitized+redacted plain text when `budget`
   * expires.
   */
  highlightVisibleWindow(
    lines: readonly string[],
    range: VisibleWindowRange,
    context: ToolOutputHighlightContext,
    themeOrPalette: ToolThemeLike,
    budget?: HighlightBudget,
  ): HighlightWindowResult {
    const start = Math.max(0, Math.min(lines.length, Math.floor(range.start)));
    const end = Math.max(start, Math.min(lines.length, Math.floor(range.end)));
    const visibleCount = end - start;
    const palette = resolveToolHighlightPalette(themeOrPalette);
    const mode = resolveToolOutputMode(context, lines);
    const nextModeKey = `${mode}:${context.toolName ?? ""}`;

    if (this.paletteKey !== palette.cacheKey || this.modeKey !== nextModeKey) {
      this.slots.clear();
      this.statelessLru.clear();
      this.paletteKey = palette.cacheKey;
      this.modeKey = nextModeKey;
    }

    if (lines.length === 0) {
      this.slots.clear();
    } else if (lines.length < this.lastLineCount) {
      for (const idx of this.slots.keys()) {
        if (idx >= lines.length) this.slots.delete(idx);
      }
    }
    this.lastLineCount = lines.length;

    if (visibleCount === 0) {
      return {
        lines: [],
        start,
        end,
        mode,
        stats: {
          visibleCount: 0,
          cacheHits: 0,
          highlightedCount: 0,
          budgetDegradedCount: 0,
          lengthBoundedCount: 0,
        },
      };
    }

    const preSanitized = context.preSanitized === true;
    const out = new Array<string>(visibleCount);

    // NO_COLOR fast path: enforce sanitization+redaction only, zero syntax tokenization.
    if (!palette.colorEnabled || mode === "plain") {
      if (preSanitized) {
        for (let i = start; i < end; i += 1) {
          out[i - start] = lines[i]!;
        }
      } else {
        let inPem = false;
        for (let i = 0; i < start; i += 1) {
          inPem = advancePemState(lines[i]!, inPem);
        }
        for (let i = start; i < end; i += 1) {
          const redacted = sanitizeAndRedactPemLine(lines[i]!, inPem);
          out[i - start] = redacted.safe;
          inPem = redacted.inPem;
        }
      }
      return {
        lines: out,
        start,
        end,
        mode,
        stats: {
          visibleCount,
          cacheHits: 0,
          highlightedCount: 0,
          budgetDegradedCount: 0,
          lengthBoundedCount: 0,
        },
      };
    }

    const stateful = isStatefulMode(mode);
    const isReadTool = READ_TOOL_NAMES.has(context.toolName?.trim().toLowerCase() ?? "");
    const resolvedContext: ToolOutputHighlightContext = {
      ...context,
      mode,
      preSanitized: true,
    };
    const lineOpts = { budget, maxLineChars: this.maxLineChars, preSanitized: true };

    let inPem = false;
    let stateIn: HighlightLineState = "";
    let stateValid = true;
    const budgetAlreadyExhausted = isHighlightBudgetExhausted(budget);

    if (start > 0) {
      if (stateful && !budgetAlreadyExhausted) {
        for (let i = 0; i < start; i += 1) {
          if (!stateValid) {
            if (!preSanitized) inPem = advancePemState(lines[i]!, inPem);
            continue;
          }
          if (budget && i > 0 && (i & 255) === 0 && isHighlightBudgetExhausted(budget)) {
            stateIn = "";
            stateValid = false;
            if (!preSanitized) inPem = advancePemState(lines[i]!, inPem);
            continue;
          }
          let safe: string;
          if (preSanitized) {
            safe = lines[i]!;
          } else {
            const redacted = sanitizeAndRedactPemLine(lines[i]!, inPem);
            safe = redacted.safe;
            inPem = redacted.inPem;
          }
          const slot = this.slots.get(i);
          if (slot !== undefined && slot.raw === safe && slot.stateIn === stateIn) {
            stateIn = slot.stateOut;
          } else {
            if (slot !== undefined) this.slots.delete(i);
            stateIn = advanceHighlightLineState(safe, mode, stateIn, this.maxLineChars, isReadTool);
          }
        }
      } else {
        if (stateful) stateValid = false;
        if (!preSanitized) {
          for (let i = 0; i < start; i += 1) {
            inPem = advancePemState(lines[i]!, inPem);
          }
        }
      }
    }

    let cacheHits = 0;
    let highlightedCount = 0;
    let budgetDegradedCount = 0;
    let lengthBoundedCount = 0;

    for (let i = start; i < end; i += 1) {
      let safe: string;
      if (preSanitized) {
        safe = lines[i]!;
      } else {
        const redacted = sanitizeAndRedactPemLine(lines[i]!, inPem);
        safe = redacted.safe;
        inPem = redacted.inPem;
      }

      if (!stateValid) {
        // Prefix state scan did not complete within budget: degrade safely without stale cache hits.
        out[i - start] = safe;
        budgetDegradedCount += 1;
        continue;
      }

      const slot = this.slots.get(i);
      if (slot !== undefined && slot.raw === safe && (!stateful || slot.stateIn === stateIn)) {
        out[i - start] = slot.styled;
        stateIn = stateful ? slot.stateOut : "";
        cacheHits += 1;
        continue;
      }

      if (!stateful || stateIn === "") {
        const lruHit = this.lookupLru(safe);
        if (lruHit !== undefined) {
          this.setSlot(i, { raw: safe, stateIn: "", stateOut: "", styled: lruHit });
          out[i - start] = lruHit;
          stateIn = "";
          cacheHits += 1;
          continue;
        }
      }

      if (isHighlightBudgetExhausted(budget)) {
        // Do NOT cache budget-degraded fallback so the next frame upgrades cleanly.
        out[i - start] = safe;
        stateIn = "";
        if (stateful) stateValid = false;
        budgetDegradedCount += 1;
        continue;
      }

      const res = highlightToolOutputLine(safe, resolvedContext, palette, stateIn, lineOpts);
      out[i - start] = res.line;
      if (res.budgetDegraded) {
        stateIn = "";
        if (stateful) stateValid = false;
        budgetDegradedCount += 1;
      } else {
        const stateOut = stateful ? res.state : "";
        this.setSlot(i, {
          raw: safe,
          stateIn: stateful ? stateIn : "",
          stateOut,
          styled: res.line,
        });
        if ((!stateful || (stateIn === "" && stateOut === "")) && safe.length <= 2_048) {
          this.rememberLru(safe, res.line);
        }
        stateIn = stateOut;
        if (res.lengthBounded) lengthBoundedCount += 1;
        else highlightedCount += 1;
      }
    }

    return {
      lines: out,
      start,
      end,
      mode,
      stats: {
        visibleCount,
        cacheHits,
        highlightedCount,
        budgetDegradedCount,
        lengthBoundedCount,
      },
    };
  }
}

/**
 * Bounded multi-tool highlight cache pool for transcripts with large histories (e.g. 10k items)
 * and concurrent active streams sharing one 2ms frame budget.
 */
export class ToolHighlightCachePool {
  private readonly maxTools: number;
  private readonly cacheOptions: ToolOutputHighlightCacheOptions;
  private readonly caches = new Map<string, ToolOutputHighlightCache>();

  constructor(options: ToolOutputHighlightCacheOptions & { readonly maxTools?: number } = {}) {
    this.maxTools = Math.max(4, options.maxTools ?? DEFAULT_POOL_MAX_TOOLS);
    this.cacheOptions = options;
  }

  /** Retrieve or create the bounded cache for `toolId`, keeping pool memory strictly capped. */
  get(toolId: string): ToolOutputHighlightCache {
    const existing = this.caches.get(toolId);
    if (existing) {
      this.caches.delete(toolId);
      this.caches.set(toolId, existing);
      return existing;
    }
    if (this.caches.size >= this.maxTools) {
      const oldest = this.caches.keys().next().value;
      if (oldest !== undefined) this.caches.delete(oldest);
    }
    const created = new ToolOutputHighlightCache(this.cacheOptions);
    this.caches.set(toolId, created);
    return created;
  }

  /** Remove a tool's cache when removed from the transcript. */
  delete(toolId: string): void {
    this.caches.delete(toolId);
  }

  /** Clear all tool caches (e.g. on session clear or theme change). */
  clear(): void {
    this.caches.clear();
  }

  /** Number of tool caches currently retained in the pool. */
  get size(): number {
    return this.caches.size;
  }

  /** Create a fresh shared per-frame highlight budget (default 2ms). */
  createFrameBudget(budgetMs = DEFAULT_HIGHLIGHT_BUDGET_MS, now?: () => number): HighlightBudget {
    return createHighlightBudget(budgetMs, now);
  }
}
