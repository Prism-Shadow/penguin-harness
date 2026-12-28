/**
 * The composer's attachments as a store: every image and file staged in one draft, each with its
 * own state, from the moment it is picked to the moment the message that carries it is accepted.
 *
 * A picked image becomes a tile at once (`processing`), is decoded and normalized — or, with
 * "Upload original images" on when it was picked, kept at original quality — off the main thread
 * (prepare-image.ts), then uploaded on its own (`uploading`, with progress) to the server
 * the conversation runs on (stage-upload.ts), and is `ready` once the server holds it. A file
 * skips the image step. Anything that fails stops at `error` with its reason; an upload that
 * failed can be retried; one that lost its connection is first retried by itself, a few times
 * (upload-retry.ts). A message names a ready item by its upload id; an item whose upload
 * lives on another server than the message's target (a draft moved to another machine, a
 * hand-off), or whose server has no staging at all, goes inline as a data URL instead. One that
 * waited until the server is about to drop it is uploaded again (`renew`).
 *
 * It is a plain object outside React, with a subscribe/snapshot pair for useSyncExternalStore,
 * because its work outlives a render: an unsent message (draft-uploads.ts) keeps its tray, and an
 * upload that finishes while the composer is hidden or unmounted lands in it all the same.
 *
 * The heavy edges — decoding and the network — are ports, so the tray's rules can be exercised
 * with fakes: a picked batch is tiled before any image is touched, the per-message caps refuse
 * the excess at intake, and a refused upload says why.
 */
import type { UploadLimits } from "@prismshadow/penguin-server/api";
import { randomHex } from "../random-id";
import { MB_BYTES } from "../upload-limits";
import type { KeptFile, TrayKeep } from "./kept-files";
import { IMAGE_SOURCE_MAX_MB } from "./image-plan";
import type { ImageQuality } from "./image-plan";
import { UnreadableImage } from "./image-process";
import { prepareImage, type PreparedImage } from "./prepare-image";
import { StageError, unstage, uploadQueue, type UploadKind } from "./stage-upload";
import { UPLOAD_ATTEMPTS, waitToRetry } from "./upload-retry";

export type TrayItemState = "processing" | "uploading" | "ready" | "error";

/**
 * Why an item stopped: `unreadable` (the browser could not decode the image — not retryable),
 * `heic` (the same, for a HEIC photo, which most browsers cannot decode: the tile says how to get
 * a JPEG instead), `too_large` (over a per-file ceiling the server named), `refused` (another
 * reason the server named, in `message`), `network` (no answer, after the automatic retries),
 * `lost` (kept with the draft, but its bytes are not here any more: only its name is left).
 */
export type TrayErrorReason = "unreadable" | "heic" | "too_large" | "refused" | "network" | "lost";

interface TrayItemBase {
  /** This tray's key for the item (stable across state changes). */
  readonly id: string;
  readonly name: string;
  readonly state: TrayItemState;
  /** Upload progress, 0..1, meaningful while `uploading`. */
  readonly progress: number;
  readonly error: { reason: TrayErrorReason; message?: string } | null;
  /** The bytes to send (an image's prepared copy); null for content restored as a URL. */
  readonly blob: Blob | null;
  /** Content restored from a recalled message: a `data:` (or, for an image, http(s)) URL. */
  readonly url: string | null;
  /** Where the bytes are staged, once they are, and since when. */
  readonly upload: { server: string | null; uploadId: string; at: number } | null;
  /** The server the item was added for: where it uploads, and retries. */
  readonly server: string | null;
}

export interface TrayImage extends TrayItemBase {
  readonly kind: "image";
  /** The tile's picture: a small thumbnail, or the restored URL; null until it is made. */
  readonly thumbUrl: string | null;
  /** The lightbox's picture. */
  readonly fullUrl: string | null;
}

export interface TrayFile extends TrayItemBase {
  readonly kind: "file";
  /** Its size in bytes, for the tile. */
  readonly size: number;
  /** Its media type, for the upload and the inline fallback. */
  readonly type: string;
}

export type TrayItem = TrayImage | TrayFile;

/** Local preview until send, or an already encoded clip restored from a queued message. */
interface TrayAudio {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly src: string;
  readonly blob: Blob | null;
}

/** A clip as it is kept with its draft (kept-files.ts): bytes that go inline, never uploaded. */
export interface KeptClip {
  readonly kind: "audio";
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly type: string;
  readonly blob: Blob | null;
  readonly url: string | null;
  readonly upload: null;
  readonly server: null;
  readonly error: null;
}

export interface TraySnapshot {
  readonly audio: readonly TrayAudio[];
  readonly images: readonly TrayImage[];
  readonly files: readonly TrayFile[];
}

/** What the tray needs from the conversation it was picked into. */
export interface IntakeContext {
  /** The server the conversation runs on (null: this one). */
  server: string | null;
  limits: UploadLimits;
  /** Says why some of a batch was not taken; called once per kind of refusal. */
  refuse: (refusal: IntakeRefusal) => void;
  /**
   * How the batch's images are sent (normalized when absent): the account's "Upload original
   * images" as it stood when they were picked. A tile keeps it; turning the setting over later
   * changes only what is picked next.
   */
  quality?: ImageQuality;
}

/** A batch the tray did not take all of, and why. */
export type IntakeRefusal =
  | { kind: "too_many_images"; max: number; dropped: number }
  | { kind: "too_many_files"; max: number; dropped: number }
  | { kind: "too_large"; name: string; limitMb: number }
  /**
   * Images of the batch the browser could not decode (`heic` when any was a HEIC photo). Their
   * tiles say so too, but only as a hint, which a touch screen never shows: this is the words a
   * phone gets. Said once per batch, when the first one fails.
   */
  | { kind: "unreadable"; heic: boolean };

/** The parts of a message the tray contributes, in the shapes the task and steer routes take. */
export type ImagePart = { uploadId: string } | { imageUrl: string };
export type FilePart =
  { fileName: string; uploadId: string } | { fileName: string; dataUrl: string };

/** The tray's edges, swapped for fakes in tests. */
export interface TrayPorts {
  prepare(source: Blob, quality: ImageQuality): Promise<PreparedImage>;
  stage(
    blob: Blob,
    meta: { kind: UploadKind; name: string; type: string },
    server: string | null,
    onProgress: (fraction: number) => void,
    signal: AbortSignal,
  ): Promise<{ uploadId: string }>;
  unstage(uploadId: string, server: string | null): void;
  /** Releases an object URL the tray made (a thumbnail, a lightbox picture). */
  revoke(url: string): void;
  readDataUrl(blob: Blob): Promise<string>;
  /** Waits before the next try of an upload whose `attempt`-th try lost its connection; rejects when `signal` aborts. */
  waitToRetry(attempt: number, signal: AbortSignal): Promise<void>;
}

function readDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("read"));
    reader.onerror = () => reject(reader.error ?? new Error("read"));
    reader.readAsDataURL(blob);
  });
}

const browserPorts = (): TrayPorts => ({
  prepare: prepareImage,
  stage: uploadQueue(),
  unstage,
  revoke: (url) => {
    if (url.startsWith("blob:")) URL.revokeObjectURL(url);
  },
  readDataUrl,
  waitToRetry,
});

/** Approximate decoded size of a base64 data URL (a restored file's tile; display only). */
function dataUrlBytes(dataUrl: string): number {
  const body = dataUrl.slice(dataUrl.indexOf(",") + 1).replace(/[=\s]+/g, "");
  return Math.floor((body.length * 3) / 4);
}

/** A data URL's media type (`data:<type>;base64,…`). */
function dataUrlType(dataUrl: string): string {
  const m = /^data:([^;,]*)/.exec(dataUrl);
  return m?.[1] ?? "";
}

/** Unique beyond this page: a kept item (kept-files.ts) comes back under its id. */
const nextId = () => `att-${randomHex(16)}`;

/** An hour less than the server keeps an unused upload for (STAGED_UPLOAD_TTL_MS in upload-staging.ts). */
export const UPLOAD_KEPT_MS = 23 * 60 * 60 * 1000;

/** Progress is drawn in whole steps: a repaint per percent of a fast upload is wasted work. */
const PROGRESS_STEP = 0.05;

export class AttachmentTray {
  #images: TrayImage[] = [];
  #files: TrayFile[] = [];
  #audio: TrayAudio[] = [];
  #snapshot: TraySnapshot = { images: [], audio: [], files: [] };
  readonly #listeners = new Set<() => void>();
  readonly #aborts = new Map<string, AbortController>();
  #keep: TrayKeep | null = null;

  constructor(private readonly ports: TrayPorts = browserPorts()) {}

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  getSnapshot = (): TraySnapshot => this.#snapshot;

  /** Nothing staged at all. */
  get isEmpty(): boolean {
    return this.#images.length === 0 && this.#files.length === 0 && this.#audio.length === 0;
  }

  /** Items still being processed or uploaded: a message cannot carry them yet. */
  get busy(): number {
    return this.#all().filter((i) => i.state === "processing" || i.state === "uploading").length;
  }

  /** Items that stopped on an error: removed or retried before a send. */
  get failed(): number {
    return this.#all().filter((i) => i.state === "error").length;
  }

  #all(): TrayItem[] {
    return [...this.#images, ...this.#files];
  }

  /** Where the draft's files are kept across a reload (kept-files.ts); null: nowhere. */
  get keep(): TrayKeep | null {
    return this.#keep;
  }

  /** Reports every change to `keep` from now on, except `dispose`, which drops the tray, not the draft. */
  keepIn(keep: TrayKeep | null): void {
    this.#keep = keep;
    keep?.changed(this.#kept());
  }

  /** Everything staged, as it is kept: the clips too, which no upload or state belongs to. */
  #kept(): (TrayItem | KeptClip)[] {
    const clips = this.#audio.map(({ id, name, size, src, blob }): KeptClip => ({
      kind: "audio",
      id,
      name,
      size,
      type: blob?.type ?? dataUrlType(src),
      blob,
      url: blob ? null : src,
      upload: null,
      server: null,
      error: null,
    }));
    return [...this.#all(), ...clips];
  }

  #emit(): void {
    this.#keep?.changed(this.#kept());
    this.#snapshot = { images: this.#images, audio: this.#audio, files: this.#files };
    for (const listener of this.#listeners) listener();
  }

  #patch(id: string, patch: Partial<TrayImage> | Partial<TrayFile>): void {
    const images = this.#images.map((i) => (i.id === id ? ({ ...i, ...patch } as TrayImage) : i));
    const files = this.#files.map((f) => (f.id === id ? ({ ...f, ...patch } as TrayFile) : f));
    this.#images = images;
    this.#files = files;
    this.#emit();
  }

  #find(id: string): TrayItem | undefined {
    return this.#all().find((i) => i.id === id);
  }

  /**
   * Takes picked images: each becomes a tile right away, before anything is decoded, and is then
   * processed and uploaded in the background. Past the per-message count, the rest are refused
   * (one refusal for the lot); an original past IMAGE_SOURCE_MAX_MB is refused by name.
   */
  addImages(files: readonly File[], ctx: IntakeContext): void {
    const room = Math.max(0, ctx.limits.imageMaxCount - this.#images.length);
    const sized: File[] = [];
    for (const file of files) {
      if (file.size > IMAGE_SOURCE_MAX_MB * MB_BYTES) {
        ctx.refuse({ kind: "too_large", name: file.name, limitMb: IMAGE_SOURCE_MAX_MB });
      } else sized.push(file);
    }
    const taken = sized.slice(0, room);
    if (sized.length > taken.length) {
      ctx.refuse({
        kind: "too_many_images",
        max: ctx.limits.imageMaxCount,
        dropped: sized.length - taken.length,
      });
    }
    if (taken.length === 0) return;
    const added: TrayImage[] = taken.map((file) => ({
      kind: "image",
      id: nextId(),
      name: file.name || "image",
      state: "processing",
      progress: 0,
      error: null,
      blob: null,
      url: null,
      upload: null,
      server: ctx.server,
      thumbUrl: null,
      fullUrl: null,
    }));
    this.#images = [...this.#images, ...added];
    this.#emit();
    let said = false;
    const unreadable = (heic: boolean) => {
      if (said) return;
      said = true;
      ctx.refuse({ kind: "unreadable", heic });
    };
    const quality = ctx.quality ?? "normalized";
    added.forEach(
      (item, i) => void this.#prepareThenUpload(item.id, taken[i]!, quality, unreadable),
    );
  }

  /**
   * Takes picked files: past the per-file ceiling a file is refused by name, past the per-message
   * count the rest are refused together; the others upload in the background.
   */
  addFiles(files: Iterable<File>, ctx: IntakeContext): void {
    const room = Math.max(0, ctx.limits.attachmentMaxCount - this.#files.length);
    const sized: File[] = [];
    for (const file of files) {
      if (file.size > ctx.limits.attachmentMaxMb * MB_BYTES) {
        ctx.refuse({ kind: "too_large", name: file.name, limitMb: ctx.limits.attachmentMaxMb });
      } else sized.push(file);
    }
    const taken = sized.slice(0, room);
    if (sized.length > taken.length) {
      ctx.refuse({
        kind: "too_many_files",
        max: ctx.limits.attachmentMaxCount,
        dropped: sized.length - taken.length,
      });
    }
    if (taken.length === 0) return;
    const added: TrayFile[] = taken.map((file) => ({
      kind: "file",
      id: nextId(),
      name: file.name,
      size: file.size,
      type: file.type,
      state: "uploading",
      progress: 0,
      error: null,
      blob: file,
      url: null,
      upload: null,
      server: ctx.server,
    }));
    this.#files = [...this.#files, ...added];
    this.#emit();
    for (const item of added) void this.#upload(item.id);
  }

  /** Clips travel inline. Keep bytes local and encode them only when the user sends. */
  addAudio(file: File, mime: "audio/wav" | "audio/mpeg"): void {
    const blob = file.slice(0, file.size, mime);
    this.#audio = [
      ...this.#audio,
      {
        id: nextId(),
        name: file.name,
        size: file.size,
        src: URL.createObjectURL(blob),
        blob,
      },
    ];
    this.#emit();
  }

  async audioParts(): Promise<string[]> {
    return Promise.all(
      this.#audio.map((clip) => (clip.blob ? this.ports.readDataUrl(clip.blob) : clip.src)),
    );
  }

  /**
   * Puts a recalled message's attachments back, in front of what is staged: they were composed
   * first. They come back as URLs, already whole, so they are ready at once and go inline.
   */
  restore(recalled: {
    images: readonly string[];
    audio?: readonly string[];
    files: readonly { fileName: string; dataUrl: string }[];
  }): void {
    const images: TrayImage[] = recalled.images.map((url) => ({
      kind: "image",
      id: nextId(),
      name: "image",
      state: "ready",
      progress: 1,
      error: null,
      blob: null,
      url,
      upload: null,
      server: null,
      thumbUrl: url,
      fullUrl: url,
    }));
    const files: TrayFile[] = recalled.files.map((f) => ({
      kind: "file",
      id: nextId(),
      name: f.fileName,
      size: dataUrlBytes(f.dataUrl),
      type: dataUrlType(f.dataUrl),
      state: "ready",
      progress: 1,
      error: null,
      blob: null,
      url: f.dataUrl,
      upload: null,
      server: null,
    }));
    const audio = (recalled.audio ?? []).map((src, i) => ({
      id: nextId(),
      name: `audio-${i + 1}.${/^data:audio\/(mpeg|mp3);/i.test(src) ? "mp3" : "wav"}`,
      size: dataUrlBytes(src),
      src,
      blob: null,
    }));
    if (images.length === 0 && files.length === 0 && audio.length === 0) return;
    this.#audio = [...audio, ...this.#audio];
    this.#images = [...images, ...this.#images];
    this.#files = [...files, ...this.#files];
    this.#emit();
  }

  /**
   * Puts back what a draft had before a reload (kept-files.ts), in front of what was staged
   * since. A file whose staged copy still counts is ready at once and one without uploads again;
   * one whose bytes are gone stays as a failed item under its name, to be attached again.
   */
  bringBack(
    kept: readonly Pick<
      KeptFile,
      "id" | "kind" | "name" | "size" | "type" | "server" | "blob" | "url" | "upload"
    >[],
  ): void {
    const images: TrayImage[] = [];
    const audio: TrayAudio[] = [];
    const files: TrayFile[] = [];
    for (const { id, kind, name, size, type, server, blob, url, upload } of kept) {
      const item = { id, name, progress: 0, error: null, server, blob, url, upload };
      if (blob === null && url === null) {
        files.push({
          ...item,
          kind: "file",
          size,
          type,
          state: "error",
          error: { reason: "lost" },
        });
      } else if (kind === "audio") {
        audio.push({ id, name, size, src: blob ? URL.createObjectURL(blob) : url!, blob });
      } else if (kind === "file") {
        const state = upload || blob === null ? "ready" : "uploading";
        files.push({ ...item, kind, size, type, state });
      } else {
        const state = blob === null ? "ready" : "processing";
        images.push({ ...item, kind, thumbUrl: url, fullUrl: url, state });
      }
    }
    this.#audio = [...audio, ...this.#audio];
    this.#images = [...images, ...this.#images];
    this.#files = [...files, ...this.#files];
    this.#emit();
    for (const { id, blob, state } of images) {
      // The bytes are the copy to send already: this only makes the tile's pictures.
      if (state === "processing" && blob) void this.#prepareThenUpload(id, blob, "original");
    }
    for (const { id, state } of files) if (state === "uploading") void this.#upload(id);
  }

  /** Takes one item back: its work stops, its staged copy is dropped, its pictures released. */
  remove(id: string): void {
    const clip = this.#audio.find((a) => a.id === id);
    if (clip) {
      if (clip.blob) this.ports.revoke(clip.src);
      this.#audio = this.#audio.filter((a) => a !== clip);
      this.#emit();
      return;
    }
    const item = this.#find(id);
    if (!item) return;
    this.#release(item, true);
    this.#images = this.#images.filter((i) => i.id !== id);
    this.#files = this.#files.filter((f) => f.id !== id);
    this.#emit();
  }

  /** Every ordinary file goes (goal mode takes images and audio); their staged copies are dropped. */
  removeFiles(): void {
    if (this.#files.length === 0) return;
    for (const f of this.#files) this.#release(f, true);
    this.#files = [];
    this.#emit();
  }

  /**
   * Empties the tray once a message carrying it was accepted. The server consumed the staged
   * copies it named; any it did not (an item sent inline) is dropped here.
   */
  clear(sent: { consumedOn: string | null } | null = null): void {
    for (const item of this.#all()) {
      const consumed =
        sent !== null && item.upload !== null && item.upload.server === sent.consumedOn;
      this.#release(item, !consumed);
    }
    for (const clip of this.#audio) if (clip.blob) this.ports.revoke(clip.src);
    this.#audio = [];
    this.#images = [];
    this.#files = [];
    this.#emit();
  }

  /**
   * Throws everything away (a discarded draft, a deleted conversation, a sign-out). The staged
   * copies go too, unless the message is kept (`keepIn`) and may name them again.
   */
  dispose(): void {
    const kept = this.#keep !== null;
    this.#keep = null;
    for (const item of this.#all()) this.#release(item, !kept);
    for (const clip of this.#audio) if (clip.blob) this.ports.revoke(clip.src);
    this.#audio = [];
    this.#images = [];
    this.#files = [];
    this.#emit();
  }

  /** Retries a failed upload (an image that could not be decoded has nothing to retry). */
  retry(id: string): void {
    const item = this.#find(id);
    if (!item || item.state !== "error" || item.blob === null) return;
    this.#patch(id, { state: "uploading", progress: 0, error: null });
    void this.#upload(id);
  }

  /** Uploads again what waited so long that the server drops it, or has: it is `busy` until then. */
  renew(): void {
    for (const { id, blob, upload } of this.#all()) {
      if (!blob || !upload || Date.now() - upload.at < UPLOAD_KEPT_MS) continue;
      this.ports.unstage(upload.uploadId, upload.server);
      this.#patch(id, { state: "uploading", progress: 0, upload: null });
      void this.#upload(id);
    }
  }

  #release(item: TrayItem, unstageIt: boolean): void {
    this.#aborts.get(item.id)?.abort();
    this.#aborts.delete(item.id);
    if (unstageIt && item.upload) this.ports.unstage(item.upload.uploadId, item.upload.server);
    if (item.kind === "image") {
      for (const url of new Set([item.thumbUrl, item.fullUrl])) {
        if (url && url !== item.url) this.ports.revoke(url);
      }
    }
  }

  async #prepareThenUpload(
    id: string,
    source: Blob,
    quality: ImageQuality,
    unreadable?: (heic: boolean) => void,
  ): Promise<void> {
    let prepared: PreparedImage;
    try {
      prepared = await this.ports.prepare(source, quality);
    } catch (err) {
      const heic = err instanceof UnreadableImage && err.heif;
      if (this.#find(id)) {
        this.#patch(id, { state: "error", error: { reason: heic ? "heic" : "unreadable" } });
        unreadable?.(heic);
      }
      return;
    }
    const item = this.#find(id);
    if (!item) {
      // Removed while it was being prepared.
      this.ports.revoke(prepared.thumbUrl);
      this.ports.revoke(prepared.fullUrl);
      return;
    }
    this.#patch(id, {
      blob: item.blob ?? prepared.blob,
      thumbUrl: prepared.thumbUrl,
      fullUrl: prepared.fullUrl,
      state: item.upload ? "ready" : "uploading",
      progress: 0,
    });
    if (!item.upload) await this.#upload(id);
  }

  async #upload(id: string): Promise<void> {
    const item = this.#find(id);
    if (!item || item.blob === null) return;
    const abort = new AbortController();
    this.#aborts.set(id, abort);
    try {
      for (let attempt = 1; ; attempt++) {
        const outcome = await this.#try(id, item, abort.signal);
        if (outcome !== "lost") return;
        if (attempt >= UPLOAD_ATTEMPTS) {
          this.#patch(id, { state: "error", error: { reason: "network" } });
          return;
        }
        // Still uploading as far as the tile is concerned: it starts over from the first byte.
        this.#patch(id, { progress: 0 });
        try {
          await this.ports.waitToRetry(attempt, abort.signal);
        } catch {
          return; // removed while it waited
        }
        if (!this.#find(id)) return;
      }
    } finally {
      if (this.#aborts.get(id) === abort) this.#aborts.delete(id);
    }
  }

  /** One try of an upload: settles the item, or says the connection was lost (`lost`). */
  async #try(id: string, item: TrayItem, signal: AbortSignal): Promise<"settled" | "lost"> {
    let shown = 0;
    try {
      const { uploadId } = await this.ports.stage(
        item.blob!,
        {
          kind: item.kind,
          name: item.name,
          type: item.kind === "image" ? item.blob!.type : item.type,
        },
        item.server,
        (fraction) => {
          if (fraction - shown >= PROGRESS_STEP && this.#find(id)) {
            shown = fraction;
            this.#patch(id, { progress: fraction });
          }
        },
        signal,
      );
      if (!this.#find(id)) {
        // Removed while it uploaded: the server holds a copy nothing will name.
        this.ports.unstage(uploadId, item.server);
        return "settled";
      }
      this.#patch(id, {
        state: "ready",
        progress: 1,
        upload: { server: item.server, uploadId, at: Date.now() },
      });
      return "settled";
    } catch (err) {
      if (!this.#find(id) || signal.aborted) return "settled";
      if (
        err instanceof StageError &&
        (err.kind === "unsupported" || err.code === "too_many_uploads")
      ) {
        // A server without staging, or one already holding this user's whole allowance (drafts
        // left in closed tabs wait out their day there): the bytes go inline with the message,
        // as they always did — a prepared image is a few MB at most, small enough for that.
        this.#patch(id, { state: "ready", progress: 1 });
        return "settled";
      }
      if (err instanceof StageError && err.kind === "refused") {
        const tooLarge = err.code === "image_too_large" || err.code === "file_too_large";
        this.#patch(id, {
          state: "error",
          error: { reason: tooLarge ? "too_large" : "refused", message: err.message },
        });
        return "settled";
      }
      return "lost";
    }
  }

  /**
   * The images as a message to `target` names them: by upload id where they are staged on that
   * server, inline otherwise. Only ready items; call when `busy` and `failed` are both zero.
   */
  async imageParts(target: string | null): Promise<ImagePart[]> {
    const parts: ImagePart[] = [];
    for (const item of this.#images) {
      if (item.state !== "ready") continue;
      if (item.upload && item.upload.server === target)
        parts.push({ uploadId: item.upload.uploadId });
      else if (item.blob) parts.push({ imageUrl: await this.ports.readDataUrl(item.blob) });
      else if (item.url) parts.push({ imageUrl: item.url });
    }
    return parts;
  }

  /** The files as a message to `target` names them (see imageParts). */
  async fileParts(target: string | null): Promise<FilePart[]> {
    const parts: FilePart[] = [];
    for (const item of this.#files) {
      if (item.state !== "ready") continue;
      if (item.upload && item.upload.server === target) {
        parts.push({ fileName: item.name, uploadId: item.upload.uploadId });
      } else if (item.blob) {
        parts.push({ fileName: item.name, dataUrl: await this.ports.readDataUrl(item.blob) });
      } else if (item.url) parts.push({ fileName: item.name, dataUrl: item.url });
    }
    return parts;
  }
}
