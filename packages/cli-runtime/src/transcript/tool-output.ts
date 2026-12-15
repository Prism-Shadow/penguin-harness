/**
 * Bounded retention for tool outputs and image attachments in `Transcript`.
 *
 * Terminal views only need a bounded head+tail slice of huge tool outputs (the head gives
 * context, the tail carries verdicts/errors) and the count of attached images — retaining
 * multi-megabyte logs or base64 data URLs in memory bloats long interactive sessions without
 * improving what fits on screen.
 */

/** Default maximum retained characters per tool call output (64 KiB). */
export const DEFAULT_MAX_TOOL_OUTPUT_CHARS = 64 * 1024;

/** Minimum cap accepted for bounded tool output so head+tail splitting stays well-formed. */
const MIN_TOOL_OUTPUT_CHARS = 64;

/** Interned placeholder stored per attached image instead of raw base64 bytes. */
export const IMAGE_PLACEHOLDER = "[image]";

/** Result of bounding a tool output string (streaming or complete). */
export interface BoundedToolOutput {
  text: string;
  truncated: boolean;
  totalChars: number;
  omittedChars: number;
  totalLines: number;
  retainedHeadLines?: number;
}

/** Counts display lines in `text` without allocating a split array (ignores a single trailing `\n`). */
export function countOutputLines(text: string): number {
  if (text.length === 0) return 0;
  let lines = 1;
  const limit = text.charCodeAt(text.length - 1) === 10 ? text.length - 1 : text.length;
  for (let i = 0; i < limit; i++) {
    if (text.charCodeAt(i) === 10) lines += 1;
  }
  return lines;
}

function splitBudgets(maxChars: number): { cap: number; headBudget: number; tailBudget: number } {
  const cap = Math.max(MIN_TOOL_OUTPUT_CHARS, Math.floor(maxChars));
  const headBudget = Math.max(16, Math.floor(cap / 4));
  // Reserve 1 char for a joining newline when `head` does not end with one.
  const tailBudget = Math.max(16, cap - headBudget - 1);
  return { cap, headBudget, tailBudget };
}

function snapHead(head: string): string {
  const lastNl = head.lastIndexOf("\n");
  return lastNl > 0 ? head.slice(0, lastNl + 1) : head;
}

function snapTail(tail: string): string {
  const firstNl = tail.indexOf("\n");
  return firstNl !== -1 && firstNl < tail.length - 1 ? tail.slice(firstNl + 1) : tail;
}

function joinHeadTail(head: string, tail: string): string {
  return head.endsWith("\n") ? `${head}${tail}` : `${head}\n${tail}`;
}

/** Bounds a complete tool output string to at most `maxChars`, keeping head + tail on line boundaries. */
export function boundToolOutputText(
  raw: string,
  maxChars = DEFAULT_MAX_TOOL_OUTPUT_CHARS,
): BoundedToolOutput {
  const { cap, headBudget, tailBudget } = splitBudgets(maxChars);
  const totalLines = countOutputLines(raw);
  if (raw.length <= cap) {
    return { text: raw, truncated: false, totalChars: raw.length, omittedChars: 0, totalLines };
  }
  const head = snapHead(raw.slice(0, headBudget));
  const tail = snapTail(raw.slice(raw.length - tailBudget));
  const text = joinHeadTail(head, tail);
  return {
    text,
    truncated: true,
    totalChars: raw.length,
    omittedChars: Math.max(0, raw.length - text.length),
    totalLines,
    retainedHeadLines: countOutputLines(head),
  };
}

/**
 * Streaming bounded accumulator for `partial_tool_call_output` chunks.
 *
 * Retains full text while `totalChars <= maxChars`; once exceeded, freezes the head prefix
 * and maintains a rolling tail window capped at `tailBudget` so arbitrary-length streams
 * stay strictly bounded in memory.
 */
export class StreamingToolOutput {
  private readonly cap: number;
  private readonly headBudget: number;
  private readonly tailBudget: number;
  private raw = "";
  private head = "";
  private headLines = 0;
  private tail = "";
  private truncated = false;
  private totalChars = 0;
  private newlineCount = 0;
  private lastCharWasNewline = false;

  constructor(maxChars = DEFAULT_MAX_TOOL_OUTPUT_CHARS) {
    const budgets = splitBudgets(maxChars);
    this.cap = budgets.cap;
    this.headBudget = budgets.headBudget;
    this.tailBudget = budgets.tailBudget;
  }

  /** Appends one streamed output delta and returns the current bounded view. */
  push(chunk: string): BoundedToolOutput {
    if (chunk.length === 0) return this.snapshot();

    this.totalChars += chunk.length;
    for (let i = 0; i < chunk.length; i++) {
      if (chunk.charCodeAt(i) === 10) this.newlineCount += 1;
    }
    this.lastCharWasNewline = chunk.charCodeAt(chunk.length - 1) === 10;

    if (!this.truncated) {
      if (this.raw.length + chunk.length <= this.cap) {
        this.raw += chunk;
        return this.snapshot();
      }
      // Transition to head + rolling tail without concatenating a multi-MB chunk onto `raw`.
      const headNeed = Math.max(0, this.headBudget - this.raw.length);
      const rawHead =
        this.raw.length >= this.headBudget
          ? this.raw.slice(0, this.headBudget)
          : this.raw + chunk.slice(0, headNeed);
      this.head = snapHead(rawHead);
      this.headLines = countOutputLines(this.head);

      if (chunk.length >= this.tailBudget) {
        this.tail = chunk.slice(chunk.length - this.tailBudget);
      } else {
        const tailNeed = this.tailBudget - chunk.length;
        const rawTail =
          this.raw.length > tailNeed ? this.raw.slice(this.raw.length - tailNeed) : this.raw;
        this.tail = rawTail + chunk;
      }
      this.raw = "";
      this.truncated = true;
      return this.snapshot();
    }

    if (chunk.length >= this.tailBudget) {
      this.tail = chunk.slice(chunk.length - this.tailBudget);
    } else {
      const combined = this.tail + chunk;
      this.tail =
        combined.length > this.tailBudget
          ? combined.slice(combined.length - this.tailBudget)
          : combined;
    }
    return this.snapshot();
  }

  /** Current bounded view without mutating state. */
  snapshot(): BoundedToolOutput {
    const totalLines =
      this.totalChars === 0 ? 0 : this.newlineCount - (this.lastCharWasNewline ? 1 : 0) + 1;
    if (!this.truncated) {
      return {
        text: this.raw,
        truncated: false,
        totalChars: this.totalChars,
        omittedChars: 0,
        totalLines,
      };
    }
    const text = joinHeadTail(this.head, snapTail(this.tail));
    return {
      text,
      truncated: true,
      totalChars: this.totalChars,
      omittedChars: Math.max(0, this.totalChars - text.length),
      totalLines,
      retainedHeadLines: this.headLines,
    };
  }
}

/**
 * Replaces raw image payloads (e.g. multi-MB base64 data URLs) with interned placeholder
 * strings while keeping the exact count for screen display.
 */
export function placeholderImages(images: readonly string[] | undefined): {
  count: number;
  placeholders?: string[];
} {
  if (!images || images.length === 0) return { count: 0 };
  return {
    count: images.length,
    placeholders: Array.from({ length: images.length }, () => IMAGE_PLACEHOLDER),
  };
}

/** Strips base64 payload bytes from `data:` URLs so `UserImageEntry` never pins giant buffers. */
export function sanitizeImageUrl(url: string): string {
  if (!url.startsWith("data:")) return url;
  const comma = url.indexOf(",");
  return comma === -1 ? url.slice(0, 64) : url.slice(0, Math.min(comma, 64));
}
