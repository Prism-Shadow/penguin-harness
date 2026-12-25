/**
 * Images by reference on windowed history pages.
 *
 * A Trace holds images in two shapes. The `images` of a tool output (a screenshot is ~1.5 MB
 * of text), and the user's `image_url` records of a Trace written before PRFC-0040, are base64
 * `data:` URLs inline. A user image recorded since is `penguin-file:<name>`, a file in the
 * Session scratchpad. A windowed `GET /messages` page replaces either with the URL of the route
 * that serves that one image — decoded from the record, or read from the scratchpad file the
 * record names — so a page costs its text and the browser fetches each picture as it draws it.
 * The parameterless full read is left alone.
 *
 * URL: `/api/sessions/<sessionId>/trace-image?file=<fileIndex>&ordinal=<ordinal>[&i=<k>]`
 * (under `/api/amsp/v1/sessions` on the Agent API's own pages: each door references its own
 * route), where (file, ordinal) is the record's `tracePosition`; without `i` it names the record's
 * `image_url`, with `i` the tool output's `images[k]`. A Trace record never changes, so the
 * route answers it as immutable.
 *
 * A user image recorded by reference has a second form, by its scratchpad file name:
 * `…/trace-image?name=<file name>` ({@link scratchpadImageUrl}). It needs no Trace position, so
 * it is what the Agent API hands out where a record has none to offer — its full history read,
 * and its stream frames ({@link withScratchpadImageUrls}); the Trace keeps the reference.
 *
 * Only raster types a browser renders inertly are referenced (the scratchpad route's
 * allowlist): the route serves bytes on the app's own origin, and an `image/svg+xml` or
 * `text/html` data URL served there would be a document, not a picture. Any other data URL
 * stays inline, where it is as harmless as it always was. The live stream's links follow the
 * same rule (`referableImage`, shared with the session library's stream-images.ts).
 *
 * A user audio clip recorded by reference (an `inline_data` whose `data` is `penguin-file:<name>`,
 * PRFC-0041) has no route: wherever a reference would leave for a client — a windowed page, the
 * Agent API's full read and stream frames — the record goes out with `data: ""` (zero bytes),
 * and the clip is the file the message text's `[attached file: …]` line names
 * ({@link withoutAudioReference}).
 */
import {
  isImageFileReference,
  isUserAudioRecord,
  parseAudioFileReference,
  parseImageFileReference,
} from "@prismshadow/amsp/records";
import type { ImageUrlPayload, AmspRecord, ToolCallOutputPayload } from "@prismshadow/penguin-core";
import { referableImage } from "@prismshadow/penguin-library-session/runtime/referable-image";
import { streamImageDigest } from "@prismshadow/penguin-library-session/runtime/stream-images";
import type { HistoryMessage, TracePosition } from "./trace.js";

/** Where the Web App's Session routes are served: the default base of an image reference. */
export const SESSION_ROUTES_BASE = "/api/sessions";

/** The route URL of one image slot of the record at `at` (`slot` = index into a tool output's `images`), under `base`. */
export function traceImageUrl(
  sessionId: string,
  at: TracePosition,
  slot?: number,
  base: string = SESSION_ROUTES_BASE,
): string {
  const query = `file=${at.fileIndex}&ordinal=${at.ordinal}${slot !== undefined ? `&i=${slot}` : ""}`;
  return `${base}/${encodeURIComponent(sessionId)}/trace-image?${query}`;
}

/** The route URL of a user image the Session recorded by reference, named by its scratchpad file. */
export function scratchpadImageUrl(
  sessionId: string,
  name: string,
  base: string = SESSION_ROUTES_BASE,
): string {
  return `${base}/${encodeURIComponent(sessionId)}/trace-image?name=${encodeURIComponent(name)}`;
}

/**
 * A record as the Agent API hands it out: a main-Session user image recorded by reference
 * (`penguin-file:<name>`) carries the URL that serves it, {@link scratchpadImageUrl}, instead —
 * an API client has no scratchpad to resolve the reference against. A child Session's record
 * (one with an `origin`) keeps its reference: its file is in that Session's scratchpad, behind
 * routes the parent's caller does not hold. The input is never mutated.
 */
export function withScratchpadImageUrls<M extends AmspRecord>(
  sessionId: string,
  record: M,
  base: string = SESSION_ROUTES_BASE,
): M {
  if (record.type !== "model_msg" || (record.origin?.length ?? 0) > 0) return record;
  if (isUserAudioRecord(record)) return withoutAudioReference(record);
  const payload = record.payload as ImageUrlPayload;
  if (payload.type !== "image_url" || typeof payload.image_url !== "string") return record;
  const name = parseImageFileReference(payload.image_url);
  if (name === null) return record;
  return {
    ...record,
    payload: { ...payload, image_url: scratchpadImageUrl(sessionId, name, base) },
  };
}

/**
 * A user audio record as it leaves for a client: a scratchpad reference becomes zero bytes
 * (`data: ""`), any other record is returned as it is. The input is never mutated.
 */
export function withoutAudioReference<M extends AmspRecord>(record: M): M {
  const payload = record.payload as { data?: unknown };
  if (parseAudioFileReference(payload.data) === null) return record;
  return { ...record, payload: { ...record.payload, data: "" } };
}

/**
 * The message as a windowed page serves it: each referable image of a main-session record
 * (one that carries its `tracePosition`) replaced by its route URL. Expanded subagent
 * messages carry no position and stay inline. The input is never mutated; a message with
 * nothing to replace is returned as is.
 */
export function withImagesByReference(
  sessionId: string,
  msg: HistoryMessage,
  base: string = SESSION_ROUTES_BASE,
): HistoryMessage {
  const at = msg.tracePosition;
  if (at === undefined || msg.type !== "model_msg") return msg;
  if (isUserAudioRecord(msg)) return withoutAudioReference(msg);
  const kind = (msg.payload as { type?: string }).type;
  if (kind === "image_url") {
    const payload = msg.payload as ImageUrlPayload;
    const url = payload.image_url;
    if (typeof url !== "string") return msg;
    if (referableImage(url) === null && parseImageFileReference(url) === null) return msg;
    return {
      ...msg,
      payload: { ...payload, image_url: traceImageUrl(sessionId, at, undefined, base) },
    };
  }
  if (kind === "tool_call_output") {
    const payload = msg.payload as ToolCallOutputPayload;
    if (!Array.isArray(payload.images)) return msg;
    let replaced = false;
    const images = payload.images.map((image, k) => {
      if (typeof image !== "string" || referableImage(image) === null) return image;
      replaced = true;
      return traceImageUrl(sessionId, at, k, base);
    });
    if (replaced) return { ...msg, payload: { ...payload, images } };
  }
  return msg;
}

/**
 * What one slot of a Trace record holds for the route: the user image of an `image_url` record
 * (`slot` undefined) or a tool output's `images[slot]` — decoded when it is inline, or the
 * scratchpad reference (`file`, the `penguin-file:` URL) a reader holding the Session's
 * scratchpad resolves (core `readImageReference`). Null when that slot holds no image the route
 * serves — the same test the page applied before it handed out the URL.
 */
export function traceRecordImage(
  record: AmspRecord,
  slot: number | undefined,
): { mime: string; bytes: Buffer } | { file: string } | null {
  if (record.type !== "model_msg") return null;
  const p = record.payload as { type?: string; image_url?: unknown; images?: unknown };
  let url: unknown;
  if (slot === undefined) {
    url = p.type === "image_url" ? p.image_url : undefined;
  } else if (p.type === "tool_call_output" && Array.isArray(p.images)) {
    url = (p.images as unknown[])[slot];
  }
  if (typeof url !== "string") return null;
  if (slot === undefined && isImageFileReference(url)) {
    return parseImageFileReference(url) !== null ? { file: url } : null;
  }
  const image = referableImage(url);
  if (image === null) return null;
  return { mime: image.mime, bytes: Buffer.from(url.slice(image.dataStart), "base64") };
}

/**
 * The decoded image of a Trace record whose data URL has `digest` (`streamImageDigest`): its
 * `image_url`, or one of its tool output's `images` — what a live stream's link named (the session
 * library's stream-images.ts). Null when no slot of the record holds it.
 */
export function traceRecordImageByDigest(
  record: AmspRecord,
  digest: string,
): { mime: string; bytes: Buffer } | null {
  if (record.type !== "model_msg") return null;
  const p = record.payload as { type?: string; image_url?: unknown; images?: unknown };
  const urls =
    p.type === "image_url"
      ? [p.image_url]
      : p.type === "tool_call_output" && Array.isArray(p.images)
        ? (p.images as unknown[])
        : [];
  for (const url of urls) {
    if (typeof url !== "string") continue;
    const image = referableImage(url);
    if (image === null || streamImageDigest(url) !== digest) continue;
    return { mime: image.mime, bytes: Buffer.from(url.slice(image.dataStart), "base64") };
  }
  return null;
}
