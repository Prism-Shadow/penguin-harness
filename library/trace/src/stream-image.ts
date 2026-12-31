/**
 * `GET /api/sessions/:id/stream-image/:digest`: the image a link on the Web App's live stream
 * names (spec 05, "How long stream images last"; the session library's runtime/stream-images.ts).
 *
 * The Session's channel answers while it still holds the bytes; once it has let them go, its hint
 * names the record's Session and timestamp, and the Trace answers. A digest the channel never
 * linked — the channel was reclaimed, the server restarted — or a record whose Trace holds no
 * inline copy is a 404 `stream_image_not_found`, the same answer an inaccessible Session gets from
 * the route's own access check. What a digest names never changes, so the answer is immutable;
 * only the inert raster types of referable-image.ts are ever linked.
 */
import type { Context } from "hono";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import type { StreamImages } from "@prismshadow/penguin-library-session/runtime/stream-images";
import { isStreamImageDigest } from "@prismshadow/penguin-library-session/runtime/stream-images";
import type { Traces } from "./trace.js";

export interface StreamImageDeps {
  /**
   * The table of a Session's channel, if the channel exists and its stream linked an image —
   * read without making either (a reclaimed channel stays gone).
   */
  images: (sessionId: string) => Pick<StreamImages, "lookup"> | undefined;
  traceService: Pick<Traces, "findStreamImage">;
}

const notFound = (): HttpError =>
  new HttpError(404, "stream_image_not_found", "This stream holds no such image.");

/** The route's answer for one Session the caller can read (`row`, checked by the route). */
export async function sessionStreamImage(
  c: Context,
  deps: StreamImageDeps,
  row: SessionRow,
  digest: string,
): Promise<Response> {
  if (!isStreamImageDigest(digest)) throw notFound();
  const known = deps.images(row.sessionId)?.lookup(digest) ?? null;
  if (known === null) throw notFound();
  const image =
    known.kind === "image"
      ? known
      : await deps.traceService.findStreamImage(
          row.projectId,
          row.agentId,
          row.sessionId,
          known.hint,
          digest,
        );
  if (image === null) throw notFound();
  return c.body(new Uint8Array(image.bytes), 200, {
    "content-type": image.mime,
    "x-content-type-options": "nosniff",
    "cache-control": "private, max-age=31536000, immutable",
  });
}
