/**
 * A reply's native UI blocks as text, which is all a terminal can show: ```a2ui fences through
 * A2UI's fallback (a2ui-stream.ts) and Floe's tags through Floe's. `replyText` converts a whole
 * reply; `ReplyBlocks` one that is still streaming, where a block prints once it closes and the
 * rest passes straight through.
 */
import { toFallbackMarkdown } from "@prismshadow/a2ui";
import { FallbackStream, toFallback } from "@prismshadow/floe";
import { A2uiStreamFilter } from "./a2ui-stream.js";

export const replyText = (text: string): string => toFallback(toFallbackMarkdown(text));

export class ReplyBlocks {
  private readonly fences = new A2uiStreamFilter();
  private readonly tags = new FallbackStream();

  push(delta: string): string {
    return this.tags.push(this.fences.push(delta));
  }

  flush(): string {
    return this.tags.push(this.fences.flush()) + this.tags.flush();
  }
}
