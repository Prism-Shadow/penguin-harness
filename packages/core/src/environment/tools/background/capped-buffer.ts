/**
 * CappedTextBuffer — capacity-capped unread-text buffer shared by background sessions.
 *
 * When over capacity, drops the oldest content (keeping the tail) and tallies the dropped count;
 * `drain()` prefixes a marker noting the drop count when taking all unread content (guards
 * against a chatty background process / sub-agent blowing up memory, see each session class's
 * capacity constant).
 */
export class CappedTextBuffer {
  private text = "";
  private omitted = 0; // Characters dropped due to the capacity cap, not yet read

  /** `dropLabel` is used in the drop-marker text, e.g. "earlier output" / "earlier subagent output". */
  constructor(
    private readonly cap: number,
    private readonly dropLabel: string,
  ) {}

  get isEmpty(): boolean {
    return this.text.length === 0 && this.omitted === 0;
  }

  append(chunk: string): void {
    this.text += chunk;
    // Trimming copies the whole text: with some slack, a chatty process pays for it once in
    // half a capacity of output instead of on every line.
    if (this.text.length > 1.5 * this.cap) this.trim();
  }

  /** Keeps the newest `cap` characters (the tail) and drops the oldest. */
  private trim(): void {
    const drop = this.text.length - this.cap;
    if (drop <= 0) return;
    this.text = this.text.slice(drop);
    this.omitted += drop;
  }

  /** Takes the current unread content (including the drop marker); clears the buffer. */
  drain(): string {
    if (this.isEmpty) return "";
    this.trim();
    const b = this.text;
    this.text = "";
    if (this.omitted > 0) {
      const n = this.omitted;
      this.omitted = 0;
      return `[... ${n} chars of ${this.dropLabel} dropped ...]\n${b}`;
    }
    return b;
  }
}
