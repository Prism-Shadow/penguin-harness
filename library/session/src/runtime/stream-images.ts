/**
 * Images on the Web App's live stream, by link (spec 05, "Images on the stream go as links").
 *
 * A record's images ride inline, as base64 `data:` URLs: a user's `image_url`, the `images` of a
 * tool output and of its streamed `partial_tool_call_output`. Written as they are, the stream
 * hands a phone's own photos back to it at full size, one socket frame each, and the reply and the
 * answer to `POST /tasks` wait behind them on the same socket. So the Web App's internal stream
 * (`GET /api/sessions/:id/stream`) writes each referable image (referable-image.ts) as
 *
 *   `/api/sessions/<sessionId>/stream-image/<sha256>`
 *
 * where `<sessionId>` is the stream's Session (a subagent's record on its parent's stream too) and
 * `<sha256>` the hex SHA-256 of the data URL text. Only the writing changes: the channel's buffer
 * and the Trace keep each record as it was published, and every other reader of the channel (the
 * AMSP doors, a workbench's `subscribe`, the messaging bridge) still gets the bytes.
 *
 * What a link names lives here, one table per channel, so it lives and dies with the channel:
 *
 * - Each image is held once per digest, up to {@link STREAM_IMAGE_BUDGET} of data URL text per
 *   channel; past that the one stored earliest goes first (a second publish of the same image
 *   stores it anew).
 * - An image let go leaves a hint: the Session whose Trace holds its record (the record's last
 *   origin hop, else the stream's Session) and the record's `timestamp`, at most
 *   {@link STREAM_IMAGE_HINTS} per channel. Hints come from complete records only: a streamed
 *   fragment never reaches the Trace, the complete record that follows it does.
 * - The route answers from the table, then from the Trace by the hint (stream-image.ts in the trace
 *   library). Once the hub reclaims the channel, or the server restarts, a link is unknown; a page
 *   still holding one meets a new epoch when its stream resumes, is told `resync_required`, and
 *   rebuilds from history, where the same images go by `trace-image` reference.
 *
 * The table rides on the channel object under a registry symbol ({@link streamImagesOf}) rather
 * than as a member of `Channel`: the channel hub belongs to the runtime layer and outlives a hot
 * update, so a business build pushed onto an older runtime finds its channels without such a
 * member, and the table still has to live exactly as long as the channel does.
 */
import { createHash } from "node:crypto";
import { isPartialPayload } from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import type { SessionStreamEvent } from "../session.js";
import { referableImage } from "./referable-image.js";

/** How much data URL text one channel holds, in UTF-16 code units (a base64 URL is ASCII). */
export const STREAM_IMAGE_BUDGET = 16 * 1024 * 1024;
/** How many images let go one channel can still find in the Trace. */
export const STREAM_IMAGE_HINTS = 10_000;

const DIGEST = /^[0-9a-f]{64}$/;

/** Whether `value` is a digest a link can carry: 64 lowercase hex digits. */
export function isStreamImageDigest(value: string): boolean {
  return DIGEST.test(value);
}

/** The digest a link names an image by: the hex SHA-256 of its data URL text. */
export function streamImageDigest(url: string): string {
  return createHash("sha256").update(url).digest("hex");
}

/** The link the Web App's stream writes for one image of `sessionId`'s stream. */
export function streamImageUrl(sessionId: string, digest: string): string {
  return `/api/sessions/${encodeURIComponent(sessionId)}/stream-image/${digest}`;
}

/**
 * Where a channel keeps its table: one key across hot-update generations, since the channel
 * object outlives them. A change to the table's shape that an older generation's table cannot
 * serve takes a new key, and the channel starts a fresh table under it.
 */
const TABLE_KEY = Symbol.for("penguin.session.stream-images.v1");

type TableHolder = { [TABLE_KEY]?: StreamImages };

/** The channel's table, made on first use: what the Web App's stream of that channel links into. */
export function streamImagesOf(channel: object): StreamImages {
  return ((channel as TableHolder)[TABLE_KEY] ??= new StreamImages());
}

/** The channel's table, or undefined when its stream never linked an image (or no channel). */
export function heldStreamImages(channel: object | undefined): StreamImages | undefined {
  return channel === undefined ? undefined : (channel as TableHolder)[TABLE_KEY];
}

/** Where an image let go can still be found: the record's own Trace and its timestamp. */
export interface StreamImageHint {
  sessionId: string;
  timestamp: string;
}

/** What the table knows of one digest. */
export type StreamImageLookup =
  { kind: "image"; mime: string; bytes: Buffer } | { kind: "hint"; hint: StreamImageHint } | null;

interface Held {
  url: string;
  mime: string;
  dataStart: number;
  hint: StreamImageHint | null;
}

export interface StreamImageLimits {
  /** Data URL text held, in UTF-16 code units. */
  chars: number;
  /** Hints kept for images let go. */
  hints: number;
}

/** One channel's linked images (see the module comment). */
export class StreamImages {
  /** digest → image, oldest first (a Map iterates in insertion order). */
  private readonly held = new Map<string, Held>();
  private chars = 0;
  /** digest → hint, for images let go, oldest first. */
  private readonly hints = new Map<string, StreamImageHint>();
  /** A channel event's data as the stream writes it, and the digests it links, per event. */
  private readonly written = new WeakMap<SessionStreamEvent, { data: string; digests: string[] }>();

  constructor(
    private readonly limits: StreamImageLimits = {
      chars: STREAM_IMAGE_BUDGET,
      hints: STREAM_IMAGE_HINTS,
    },
  ) {}

  /**
   * A channel event's data as the Web App's stream of `sessionId` (the channel's own Session)
   * writes it: a record's images as links, anything else as published. One event is worked out
   * once — the live broadcast and each replay of the buffered event write the same bytes — unless
   * an image it links has been let go since: a link written now must answer from the table, so the
   * event is linked again, which holds its images anew.
   */
  linkedData(evt: SessionStreamEvent, sessionId: string): string {
    // A named event is the Web App's own server event, never a record; a record with no data
    // URL in it has nothing to link.
    if (evt.event !== undefined || !evt.data.includes("data:image/")) return evt.data;
    const known = this.written.get(evt);
    if (known !== undefined && known.digests.every((d) => this.held.has(d))) return known.data;
    let record: AmspRecord;
    try {
      record = JSON.parse(evt.data) as AmspRecord;
    } catch {
      return evt.data;
    }
    const digests: string[] = [];
    const linked = this.linkInto(record, sessionId, digests);
    const data = linked === record ? evt.data : JSON.stringify(linked);
    this.written.set(evt, { data, digests });
    return data;
  }

  /**
   * The record as `sessionId`'s stream writes it: each referable image of a user `image_url`, a
   * tool output or a streamed tool output replaced by its link, and held here. The input is never
   * mutated; a record with nothing to replace is returned as is.
   */
  link(record: AmspRecord, sessionId: string): AmspRecord {
    return this.linkInto(record, sessionId, []);
  }

  private linkInto(record: AmspRecord, sessionId: string, digests: string[]): AmspRecord {
    if (record.type !== "model_msg") return record;
    const p = record.payload as { type?: unknown; image_url?: unknown; images?: unknown };
    const owner =
      record.origin !== undefined && record.origin.length > 0
        ? record.origin[record.origin.length - 1]!
        : sessionId;
    const hint = isPartialPayload(record.payload)
      ? null
      : { sessionId: owner, timestamp: record.timestamp };
    if (p.type === "image_url") {
      if (typeof p.image_url !== "string") return record;
      const digest = this.hold(p.image_url, hint);
      if (digest === null) return record;
      digests.push(digest);
      return {
        ...record,
        payload: { ...record.payload, image_url: streamImageUrl(sessionId, digest) },
      } as AmspRecord;
    }
    if (
      (p.type === "tool_call_output" || p.type === "partial_tool_call_output") &&
      Array.isArray(p.images)
    ) {
      let replaced = false;
      const images = (p.images as unknown[]).map((image) => {
        if (typeof image !== "string") return image;
        const digest = this.hold(image, hint);
        if (digest === null) return image;
        replaced = true;
        digests.push(digest);
        return streamImageUrl(sessionId, digest);
      });
      if (replaced) return { ...record, payload: { ...record.payload, images } } as AmspRecord;
    }
    return record;
  }

  /** The image a link names, or where to find it once let go, or null for a digest never linked here. */
  lookup(digest: string): StreamImageLookup {
    const held = this.held.get(digest);
    if (held !== undefined) {
      return {
        kind: "image",
        mime: held.mime,
        bytes: Buffer.from(held.url.slice(held.dataStart), "base64"),
      };
    }
    const hint = this.hints.get(digest);
    return hint !== undefined ? { kind: "hint", hint } : null;
  }

  /** Holds one image (newest), returning its digest; null when it is not referable. */
  private hold(url: string, hint: StreamImageHint | null): string | null {
    const image = referableImage(url);
    if (image === null) return null;
    const digest = streamImageDigest(url);
    const known = this.held.get(digest);
    if (known !== undefined) {
      this.held.delete(digest);
      this.held.set(digest, known);
      if (hint !== null) known.hint = hint;
      return digest;
    }
    const kept = hint ?? this.hints.get(digest) ?? null;
    this.hints.delete(digest);
    this.held.set(digest, { url, mime: image.mime, dataStart: image.dataStart, hint: kept });
    this.chars += url.length;
    // The newest image stays whatever its size: a link just written must answer.
    while (this.chars > this.limits.chars && this.held.size > 1) {
      const [oldest, entry] = this.held.entries().next().value as [string, Held];
      this.held.delete(oldest);
      this.chars -= entry.url.length;
      if (entry.hint === null) continue;
      this.hints.set(oldest, entry.hint);
      if (this.hints.size > this.limits.hints) {
        this.hints.delete(this.hints.keys().next().value!);
      }
    }
    return digest;
  }
}
