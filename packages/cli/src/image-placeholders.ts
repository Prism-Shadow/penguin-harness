/**
 * Which user image records print as `> [image]`.
 *
 * Every input image is written to the Session scratchpad and named by an
 * `[attached image: <path>]` line at the end of the user text it was sent with, so that text
 * already shows the image the way a file attachment shows: by its line. On a vision model the
 * image records right behind the text are those same images (as `penguin-file:` references), so
 * they print nothing more. An image no line names — an older Trace's, on a vision model — still
 * prints the placeholder.
 */
import { matchAttachedImageLine } from "@prismshadow/amsp/markers";
import { isModelMessage } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/penguin-core";

export class ImagePlaceholders {
  /** Images the last user text named that have not been matched to a record yet. */
  private named = 0;

  /**
   * Feeds the next record of one conversation, in order. Returns true only for a user image
   * record that no preceding line named, i.e. one that still needs its placeholder.
   */
  next(record: AmspRecord): boolean {
    if (!isModelMessage(record)) return false;
    const p = record.payload as { type?: string; role?: string; text?: string };
    if (p.type === "text" && p.role === "user") {
      this.named = (p.text ?? "")
        .split("\n")
        .filter((line) => matchAttachedImageLine(line) !== null).length;
      return false;
    }
    if (p.type === "image_url" && p.role === "user") {
      if (this.named > 0) {
        this.named -= 1;
        return false;
      }
      return true;
    }
    this.named = 0;
    return false;
  }
}
