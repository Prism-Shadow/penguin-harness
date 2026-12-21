/**
 * Composer upload staging: an image or a file goes up on its own, before the message that carries
 * it, and the message names it by `uploadId`.
 *
 * Why it exists: the composer used to put every attachment into the Task request as a base64
 * `data:` URL. Thirty phone photos made one ~200MB JSON body — one API-socket frame past the
 * WebSocket's 100MiB payload cap, which closed the socket and failed the send as a bare network
 * error, after a long freeze while the browser encoded it all. Uploaded one by one as raw bytes,
 * each attachment is a small request of its own, with its own progress, its own refusal and its
 * own retry, and the message itself stays a few hundred bytes.
 *
 * A draft chat has no Session yet, so a staged upload belongs to the **user**, not to a Session:
 * `<root>/<user hash>/<uploadId>` holds the bytes and `<uploadId>.json` what the composer said
 * about them (kind, name, media type). Referenced by a message, an upload is resolved back into
 * exactly the part shape the request would have carried inline — a data URL — so everything past
 * this point (validation, the scratchpad, core, the Trace) is unchanged. The caller deletes the
 * entries a message consumed once the message is accepted, and keeps them when it is refused, so a
 * retry of the same draft finds them again.
 *
 * Nothing references an upload the composer dropped (a tab closed mid-draft, a staged image never
 * sent): entries older than STAGED_UPLOAD_TTL_MS are swept whenever their user stages another, and
 * a user can hold at most MAX_STAGED_UPLOADS at once.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { HttpError } from "@prismshadow/penguin-library-http";
import { badRequest } from "@prismshadow/penguin-library-http/validate";
import type { AttachmentLimits } from "@prismshadow/penguin-library-setting/attachment-limits";
import {
  INLINE_IMAGE_MAX_BYTES,
  INLINE_IMAGE_MAX_MB,
  MAX_IMAGE_COUNT,
} from "@prismshadow/penguin-library-setting/attachment-limits";

/** How long an unreferenced upload is kept: a draft left open over lunch still sends. */
export const STAGED_UPLOAD_TTL_MS = 24 * 60 * 60 * 1000;

/** Pending uploads one user may hold: several full drafts' worth, far short of filling a disk. */
export const MAX_STAGED_UPLOADS = 100;

/** What an upload is for: an image the model sees, or a file it opens by path. */
export type UploadKind = "image" | "file";

/** The id a staged upload answers to: generated here, so anything else is refused before it touches a path. */
const UPLOAD_ID = /^up-[0-9a-f]{24}$/;

/** A media type as a data URL can carry it: `type/subtype`, parameters allowed, no comma. */
const MEDIA_TYPE = /^[A-Za-z0-9!#$&^_.+-]+\/[A-Za-z0-9!#$&^_.+-]+(;[^,]*)?$/;

interface StagedMeta {
  kind: UploadKind;
  name: string;
  mime: string;
  size: number;
}

/** What a successful upload answers. */
export interface StagedUpload {
  uploadId: string;
  size: number;
}

/** The input parts a message may carry, after resolution: the inline shapes the routes already validate. */
type Part = Record<string, unknown>;

/** A message's input with its staged references replaced, and the ids it consumed. */
export interface ResolvedUploads<T> {
  value: T;
  consumed: string[];
}

export class UploadStaging {
  /** When the whole root was last swept for stale entries (every user's, not just the caller's). */
  #sweptAt = 0;

  constructor(private readonly root: string) {}

  #userDir(userId: string): string {
    // Hashed so a user id never becomes a path segment of its own (any character, any length).
    return path.join(this.root, createHash("sha256").update(userId).digest("hex").slice(0, 32));
  }

  /**
   * Stage one upload from a request body stream. The per-file ceiling is enforced on the bytes
   * as they arrive, not after: an oversize upload is cut off at the limit with nothing left on
   * disk, rather than written whole and then refused.
   */
  async put(
    userId: string,
    meta: { kind: UploadKind; name: string; mime: string; declaredSize: number | null },
    body: ReadableStream<Uint8Array> | null,
    limits: AttachmentLimits,
  ): Promise<StagedUpload> {
    const name = validName(meta.name);
    const mime = meta.mime.trim();
    if (!MEDIA_TYPE.test(mime)) throw badRequest("type must be a media type such as image/png.");
    if (meta.kind === "image" && !mime.toLowerCase().startsWith("image/")) {
      throw badRequest("An image upload must have an image/* type.");
    }
    const max = meta.kind === "image" ? INLINE_IMAGE_MAX_BYTES : limits.maxBytes;
    const tooLarge = () =>
      meta.kind === "image"
        ? new HttpError(
            413,
            "image_too_large",
            `The image exceeds the ${INLINE_IMAGE_MAX_MB}MB image limit.`,
          )
        : new HttpError(
            413,
            "file_too_large",
            `Attached file exceeds the ${limits.maxBytes / (1024 * 1024)}MB limit.`,
          );
    if (meta.declaredSize !== null && meta.declaredSize > max) throw tooLarge();
    if (body === null) throw badRequest("The upload has no body.");

    const dir = this.#userDir(userId);
    await fs.mkdir(dir, { recursive: true });
    await this.#sweep(dir);
    const pending = (await fs.readdir(dir)).filter((f) => f.endsWith(".json")).length;
    if (pending >= MAX_STAGED_UPLOADS) {
      throw new HttpError(
        429,
        "too_many_uploads",
        `At most ${MAX_STAGED_UPLOADS} attachments can wait to be sent at once; send or remove some first.`,
      );
    }

    const uploadId = `up-${randomBytes(12).toString("hex")}`;
    const file = path.join(dir, uploadId);
    const handle = await fs.open(file, "wx");
    let size = 0;
    try {
      const reader = body.getReader();
      for (;;) {
        // A connection that drops mid-upload (a phone losing signal, a stalled upload the
        // composer gave up on) errors the body stream: that is the client leaving, not a server
        // fault, so it is answered as a bad request instead of surfacing as an unhandled error.
        const { done, value } = await reader.read().catch(() => {
          throw badRequest("The upload was cut off before it finished.");
        });
        if (done) break;
        size += value.byteLength;
        if (size > max) {
          await reader.cancel().catch(() => {});
          throw tooLarge();
        }
        await handle.write(value);
      }
    } catch (err) {
      await handle.close().catch(() => {});
      await fs.rm(file, { force: true });
      throw err;
    }
    await handle.close();
    if (size === 0) {
      await fs.rm(file, { force: true });
      throw badRequest("The upload is empty.");
    }
    const record: StagedMeta = { kind: meta.kind, name, mime, size };
    await fs.writeFile(`${file}.json`, JSON.stringify(record));
    return { uploadId, size };
  }

  /** Drop one staged upload (the composer's remove button). Unknown ids are not an error: the result is the same. */
  async remove(userId: string, uploadId: string): Promise<void> {
    if (!UPLOAD_ID.test(uploadId)) return;
    const file = path.join(this.#userDir(userId), uploadId);
    await Promise.all([fs.rm(file, { force: true }), fs.rm(`${file}.json`, { force: true })]);
  }

  /** Delete what an accepted message consumed. Best effort: the sweep catches anything left. */
  async consume(userId: string, ids: string[]): Promise<void> {
    await Promise.all(ids.map((id) => this.remove(userId, id).catch(() => {})));
  }

  /**
   * Resolve a task request's `input`: `{type:"image_url", uploadId}` becomes
   * `{type:"image_url", imageUrl: <data URL>}` and `{type:"file", fileName, uploadId}` becomes
   * `{type:"file", fileName, dataUrl}`. Anything else passes through for the route's own
   * validation. The per-message image count is checked here over every image part, staged or
   * inline, and the bytes resolved from staging must fit the per-message total — a reference is
   * a few bytes in the request, so the body cap no longer bounds what it brings in.
   */
  async resolveTaskInput(
    userId: string,
    input: unknown,
    limits: AttachmentLimits,
  ): Promise<ResolvedUploads<unknown>> {
    if (!Array.isArray(input)) return { value: input, consumed: [] };
    assertImageCount(input.filter((p) => isObject(p) && p.type === "image_url").length);
    const budget = { bytes: 0 };
    const consumed: string[] = [];
    const value: unknown[] = [];
    for (const [i, item] of input.entries()) {
      if (!isObject(item) || item.uploadId === undefined) {
        value.push(item);
        continue;
      }
      const field = `input[${i}]`;
      if (item.type === "image_url") {
        const staged = await this.#read(userId, item.uploadId, "image", field, limits, budget);
        value.push({ type: "image_url", imageUrl: staged.dataUrl });
        consumed.push(staged.uploadId);
      } else if (item.type === "file") {
        const staged = await this.#read(userId, item.uploadId, "file", field, limits, budget);
        value.push({
          type: "file",
          fileName: item.fileName ?? staged.name,
          dataUrl: staged.dataUrl,
        });
        consumed.push(staged.uploadId);
      } else {
        value.push(item);
      }
    }
    return { value, consumed };
  }

  /**
   * Resolve a steer request's `images` (`string | {uploadId}`) and `files`
   * (`{fileName, dataUrl} | {fileName?, uploadId}`) into their inline shapes, under the same
   * count and budget rules as a task's input.
   */
  async resolveSteer(
    userId: string,
    body: Record<string, unknown>,
    limits: AttachmentLimits,
  ): Promise<ResolvedUploads<Record<string, unknown>>> {
    const budget = { bytes: 0 };
    const consumed: string[] = [];
    const out: Record<string, unknown> = { ...body };
    if (Array.isArray(body.images)) {
      assertImageCount(body.images.length);
      const images: unknown[] = [];
      for (const [i, item] of body.images.entries()) {
        if (isObject(item) && item.uploadId !== undefined) {
          const staged = await this.#read(
            userId,
            item.uploadId,
            "image",
            `images[${i}]`,
            limits,
            budget,
          );
          images.push(staged.dataUrl);
          consumed.push(staged.uploadId);
        } else images.push(item);
      }
      out.images = images;
    }
    if (Array.isArray(body.files)) {
      const files: unknown[] = [];
      for (const [i, item] of body.files.entries()) {
        if (isObject(item) && item.uploadId !== undefined) {
          const staged = await this.#read(
            userId,
            item.uploadId,
            "file",
            `files[${i}]`,
            limits,
            budget,
          );
          files.push({ fileName: item.fileName ?? staged.name, dataUrl: staged.dataUrl });
          consumed.push(staged.uploadId);
        } else files.push(item);
      }
      out.files = files;
    }
    return { value: out, consumed };
  }

  async #read(
    userId: string,
    uploadId: unknown,
    kind: UploadKind,
    field: string,
    limits: AttachmentLimits,
    budget: { bytes: number },
  ): Promise<{ uploadId: string; name: string; dataUrl: string }> {
    if (typeof uploadId !== "string" || !UPLOAD_ID.test(uploadId)) {
      throw badRequest(`${field}.uploadId is not an upload id.`);
    }
    const file = path.join(this.#userDir(userId), uploadId);
    let meta: StagedMeta;
    let bytes: Buffer;
    try {
      meta = JSON.parse(await fs.readFile(`${file}.json`, "utf8")) as StagedMeta;
      bytes = await fs.readFile(file);
    } catch {
      throw new HttpError(
        400,
        "upload_missing",
        `${field}: the attachment is no longer on the server (it expired or was removed); attach it again.`,
      );
    }
    if (meta.kind !== kind) {
      throw badRequest(`${field}.uploadId names ${meta.kind === "image" ? "an image" : "a file"}.`);
    }
    budget.bytes += bytes.length;
    if (budget.bytes > limits.totalBytes) {
      throw new HttpError(
        413,
        "payload_too_large",
        `Attached files and images exceed the ${limits.totalBytes / (1024 * 1024)}MB total limit for one message.`,
      );
    }
    return {
      uploadId,
      name: meta.name,
      dataUrl: `data:${meta.mime};base64,${bytes.toString("base64")}`,
    };
  }

  /**
   * Remove stale entries: always the caller's own directory, and every user's at most once an
   * hour, so a user who never uploads again does not keep their abandoned drafts forever.
   */
  async #sweep(own: string): Promise<void> {
    const now = Date.now();
    const dirs = [own];
    if (now - this.#sweptAt > 60 * 60 * 1000) {
      this.#sweptAt = now;
      const all = await fs.readdir(this.root).catch(() => [] as string[]);
      for (const d of all) {
        const full = path.join(this.root, d);
        if (full !== own) dirs.push(full);
      }
    }
    for (const dir of dirs) {
      const entries = await fs.readdir(dir).catch(() => [] as string[]);
      await Promise.all(
        entries.map(async (name) => {
          const full = path.join(dir, name);
          const stat = await fs.stat(full).catch(() => null);
          if (stat !== null && now - stat.mtimeMs > STAGED_UPLOAD_TTL_MS) {
            await fs.rm(full, { force: true }).catch(() => {});
          }
        }),
      );
    }
  }
}

/** The per-message image count, over every image part of one message (staged or inline). */
export function assertImageCount(count: number): void {
  if (count > MAX_IMAGE_COUNT) {
    throw new HttpError(
      400,
      "too_many_images",
      `A message may carry at most ${MAX_IMAGE_COUNT} images.`,
    );
  }
}

function isObject(value: unknown): value is Part {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** The name the composer gave the upload: kept for a file's scratchpad name, checked like a task's `fileName`. */
function validName(name: string): string {
  if (
    name.length === 0 ||
    name.length > 255 ||
    name.includes("/") ||
    name.includes("\\") ||
    name.includes("..") ||
    name.includes("\0")
  ) {
    throw badRequest('name must be a non-empty file name without path separators or "..".');
  }
  return name;
}
