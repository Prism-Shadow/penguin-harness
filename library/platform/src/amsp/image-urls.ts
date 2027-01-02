/**
 * The Agent API's image boundary for stream frames: a user image the Session recorded by
 * reference (`penguin-file:<name>`, a file in its scratchpad) is written to an API client as the
 * URL that serves it, `…/sessions/<id>/trace-image?name=<name>` under the door's own prefix
 * (library/trace trace-images.ts). The channel, and the Trace, keep the reference; only the
 * frame's text changes.
 */
import { withScratchpadImageUrls } from "@prismshadow/penguin-library-trace/trace-images";
import type { AmspRecord } from "@prismshadow/penguin-core";

/** One record frame's `data` as the door writes it; anything else passes through untouched. */
export function scratchpadImageUrlsInFrame(
  sessionId: string,
  imageBase: string,
): (data: string) => string {
  return (data) => {
    // A frame naming no reference — nearly all of them — is never parsed.
    if (!data.includes('"penguin-file:')) return data;
    let record: AmspRecord;
    try {
      record = JSON.parse(data) as AmspRecord;
    } catch {
      return data;
    }
    const exposed = withScratchpadImageUrls(sessionId, record, imageBase);
    return exposed === record ? data : JSON.stringify(exposed);
  };
}
