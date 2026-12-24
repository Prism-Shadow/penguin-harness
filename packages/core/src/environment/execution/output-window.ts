/**
 * The part of one call's output that the model and the frontends see, bounded while it arrives.
 *
 * The budget splits in half. The head window streams live; text past it is held back in a
 * rolling tail and comes out when the call closes: as it is when everything fit, or as a
 * truncation marker followed by the last tail window. The text a call streamed and the text of
 * its complete record are therefore the same, cut or not. No cut goes through a surrogate pair.
 *
 * What the cut drops is captured beside it for the Session's recovery file, when there is an
 * archive to capture into (see truncated-tool-output-archive.ts).
 */
import type {
  TruncatedToolOutputArchive,
  TruncatedToolOutputCapture,
} from "../truncated-tool-output-archive.js";

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/** The first `max` characters, one less when the cut would keep only half of a pair. */
function headOf(text: string, max: number): string {
  const head = text.slice(0, max);
  return isHighSurrogate(head.charCodeAt(head.length - 1)) ? head.slice(0, -1) : head;
}

/** The last `max` characters, one less when the cut would keep only half of a pair. */
function tailOf(text: string, max: number): string {
  const tail = text.slice(text.length - max);
  return isLowSurrogate(tail.charCodeAt(0)) ? tail.slice(1) : tail;
}

/** Both windows around the marker; its total tells the model whether the recovery file is worth reading. */
function cutTogether(head: string, tail: string, total: number): string {
  const marker = `[output truncated: kept first ${head.length} and last ${tail.length} of ${total} chars]`;
  return [head, marker, tail].filter((part) => part !== "").join("\n");
}

export interface ClosedOutput {
  /** The whole visible text. */
  visible: string;
  /** The part of it that has not been streamed yet. */
  rest: string;
  /** The text to save: there when some was cut and there is an archive to save it to. */
  capture: TruncatedToolOutputCapture | null;
}

export class OutputWindow {
  private readonly headBudget: number;
  private readonly tailBudget: number;
  /** What went out live: the head window, so far. */
  private streamed = "";
  /** The head window is closed: nothing more streams live. */
  private headClosed = false;
  /** The text past the head window, trimmed to its end now and then. */
  private withheld = "";
  /** Characters received, dropped ones included. */
  private total = 0;
  /** The tool's own complete message: when there is one, it is the output, whatever the deltas said. */
  private whole: string | null = null;
  private capture: TruncatedToolOutputCapture | null = null;

  /** `limit` is the tool's maxOutputLength; 0 or less = no limit. */
  constructor(
    private readonly limit: number,
    private readonly archive: TruncatedToolOutputArchive | null,
  ) {
    this.headBudget = limit > 0 ? Math.floor(limit / 2) : Number.POSITIVE_INFINITY;
    this.tailBudget = limit > 0 ? limit - this.headBudget : 0;
  }

  /** Takes one delta and returns the part of it to stream now, possibly none. */
  push(text: string): string {
    this.total += text.length;
    if (this.exceeds(this.total)) this.captureDelta(text);
    if (this.headClosed) {
      this.withhold(text);
      return "";
    }
    const room = this.headBudget - this.streamed.length;
    if (text.length < room) {
      this.streamed += text;
      return text;
    }
    this.headClosed = true;
    const live = headOf(text, room);
    this.streamed += live;
    this.withhold(text.slice(live.length));
    return live;
  }

  /** Takes a complete message the tool made itself. */
  replace(text: string): void {
    this.whole = text;
    if (!this.exceeds(text.length) || this.archive === null) return;
    this.capture ??= this.archive.startCapture();
    this.capture.replace(text);
  }

  /** The output is complete. */
  close(): ClosedOutput {
    const total = this.whole?.length ?? this.total;
    const truncated = this.exceeds(total);
    let visible: string;
    if (!truncated) visible = this.whole ?? this.streamed + this.withheld;
    else if (this.whole === null) {
      visible = cutTogether(this.streamed, tailOf(this.withheld, this.tailBudget), total);
    } else {
      const head = headOf(this.whole, this.headBudget);
      visible = cutTogether(head, tailOf(this.whole, this.tailBudget), total);
    }
    // A complete message that contradicts the deltas wins; there is no way to take them back.
    const rest = visible.startsWith(this.streamed) ? visible.slice(this.streamed.length) : "";
    if (!truncated) this.capture?.cancel();
    return { visible, rest, capture: truncated ? this.capture : null };
  }

  private exceeds(length: number): boolean {
    return this.limit > 0 && length > this.limit;
  }

  private withhold(text: string): void {
    // Within the limit nothing is ever dropped. Past it the text is trimmed only when it has
    // doubled: trimming on every small delta would copy the window each time.
    const all = text.length < this.limit ? this.withheld + text : text;
    this.withheld = all.length > 2 * this.limit ? all.slice(-this.limit) : all;
  }

  /** The capture starts with the delta that passes the limit: until then, `streamed` and `withheld` are the whole text. */
  private captureDelta(text: string): void {
    if (this.archive === null) return;
    if (this.capture === null) {
      this.capture = this.archive.startCapture();
      this.capture.append(this.streamed);
      this.capture.append(this.withheld);
    }
    this.capture.append(text);
  }
}
