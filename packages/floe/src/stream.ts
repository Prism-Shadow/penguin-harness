/**
 * The text fallback of a reply while it streams, for a terminal: what is printed cannot be taken
 * back. Text passes straight through; a block is held from its first tag to its last and printed
 * once, as text. Besides that only the start of a line waits, and only while it could still
 * become a tag or a code fence.
 */
import { blockFallback } from "./fallback.js";
import type { Reported } from "./reported.js";
import { Reader, START, type State } from "./reader.js";
import { tagAt } from "./tags.js";

export class FallbackStream {
  private source = "";
  private state: State = { ...START };
  /** Where the block being held begins, or null between blocks. */
  private held: number | null = null;
  /** A block that prints nothing (`State`) takes the blank lines after it along. */
  private skipSpace = false;

  /** `reported`: what the turn reported of a self-evolution run (FallbackOptions), when asked. */
  constructor(private readonly reported?: () => Reported) {}

  /** Takes one delta of the reply; returns what to print now, possibly nothing. */
  push(delta: string): string {
    this.source += delta;
    return this.read(false);
  }

  /** The reply ended or was cut off: everything still held. Ready for the next reply afterwards. */
  flush(): string {
    let out = this.read(true);
    if (this.held !== null) out += this.block(this.source.length);
    this.source = "";
    this.state = { ...START };
    this.held = null;
    this.skipSpace = false;
    return out;
  }

  private read(end: boolean): string {
    const reader = new Reader(this.state, this.source, end);
    let out = "";
    for (;;) {
      const from = this.state.pos;
      const more = reader.step();
      const to = this.state.pos;
      if (this.held === null) {
        if (reader.outside) out += this.text(from, to);
        else {
          this.held = this.source.indexOf("<", from);
          out += this.text(from, this.held);
        }
      } else if (reader.outside) out += this.block(to);
      if (!more) return out;
    }
  }

  private text(from: number, to: number): string {
    let text = this.source.slice(from, to);
    const tag = text.trimStart();
    if (tag.startsWith("</") && tagAt(tag, 0, true).kind === "close") return "";
    if (this.skipSpace) {
      text = text.trimStart();
      if (text !== "") this.skipSpace = false;
    }
    return text;
  }

  private block(to: number): string {
    const from = this.held!;
    this.held = null;
    const text = blockFallback(
      this.source.slice(0, from),
      this.source.slice(from, to),
      this.reported?.(),
    );
    this.skipSpace = text === "";
    return text;
  }
}
