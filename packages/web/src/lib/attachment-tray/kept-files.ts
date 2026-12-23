/**
 * The attachments of unsent messages, kept in this browser so that they come back with the text
 * after a reload or a restart.
 *
 * Every staged item is one row under its draft (a conversation's composer, the new conversation,
 * a parked draft): its name from the moment it is picked, its bytes as soon as they are ready to
 * send, and where they were uploaded. The tray that holds the draft writes the rows
 * (AttachmentTray.keepIn) and drops one when its item is removed or sent; a discarded draft and a
 * deleted conversation are dropped by name (`forget`).
 *
 * The bytes stay here rather than being fetched back from the server's upload staging, which keeps
 * an unsent upload for a day and only for the server the conversation runs on: a draft's text
 * waits for as long as nobody sends it.
 *
 * Bytes are kept for KEPT_MAX_AGE_MS and up to KEPT_MAX_BYTES in all, the oldest giving way
 * first. A row outlives its bytes: a file that can't come back is still named in the composer, to
 * be attached again. Rows of another data root behind the same address are dropped, as the
 * install-scoped keys of localStorage are (install-scope.ts).
 */
import { INSTALL_ID_KEY } from "../install-scope";
import { idbKeptStore } from "./kept-files-idb";
import type { AttachmentTray, TrayItem } from "./tray";
import type { UploadKind } from "./stage-upload";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The bytes kept across every draft of this browser. */
export const KEPT_MAX_BYTES = 512 * 1024 * 1024;
/** How long a file's bytes are kept. */
export const KEPT_MAX_AGE_MS = 30 * DAY_MS;
/** How long its name is. */
const NAME_MAX_AGE_MS = 180 * DAY_MS;
/** An upload younger than this is named again as it is: half of what the server keeps one for. */
export const UPLOAD_REUSE_MS = DAY_MS / 2;

/** One kept attachment. */
export interface KeptFile {
  /** The tray item's id. */
  id: string;
  draft: string;
  /** The data root the draft belongs to (INSTALL_ID_KEY). */
  install: string | null;
  keptAt: number;
  /** Its place among the draft's attachments. */
  order: number;
  kind: UploadKind;
  /** A `file` that is a clip the model hears: a version without clips brings it back as a file. */
  clip?: boolean;
  name: string;
  size: number;
  type: string;
  /** The server it uploads to. */
  server: string | null;
  /** What is sent: the bytes, or the URL a recalled message came back with. Both null: only the name is left. */
  blob: Blob | null;
  url: string | null;
  upload: { server: string | null; uploadId: string; at: number } | null;
}

/** Where the rows are (kept-files-idb.ts); a fake in tests. */
export interface KeptStore {
  all(): Promise<KeptFile[]>;
  ofDraft(draft: string): Promise<KeptFile[]>;
  put(row: KeptFile): Promise<void>;
  /** Changes rows that are still there, in one step. */
  change(ids: readonly string[], patch: Partial<KeptFile>): Promise<void>;
  remove(ids: readonly string[]): Promise<void>;
}

/** What a tray reports to while its draft is kept. */
export interface TrayKeep {
  readonly draft: string;
  /** The draft's attachments as they now stand. */
  changed(items: readonly TrayItem[]): void;
}

/** What was last written of an item, to write only what is new. */
interface Written {
  keptAt: number;
  blob: Blob | null;
  url: string | null;
  uploadId: string | null;
}

function installId(): string | null {
  try {
    return localStorage.getItem(INSTALL_ID_KEY);
  } catch {
    return null;
  }
}

export class KeptFiles {
  /** Drafts whose rows are still being read back. */
  readonly #reading = new WeakSet<TrayKeep>();
  /** Reads and writes of attachments under way; none of them rejects. */
  readonly #busy = new Set<Promise<void>>();
  #last: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly store: KeptStore,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * One thing at a time, in the order asked for. Filing a draft's rows elsewhere and dropping what is
   * left there both read them first: side by side, the second dropped what the first had filed.
   */
  #inTurn<T>(work: () => Promise<T>): Promise<T> {
    const done = this.#last.then(work);
    this.#last = done.catch(() => {});
    return done;
  }

  /**
   * Keeps what `tray` holds under `draft` from now on. An empty tray new to this gets what the
   * draft had; a tray that was kept under another draft (one that was parked, or became a
   * conversation) takes its files along.
   */
  attach(tray: AttachmentTray, draft: string): void {
    const before = tray.keep;
    if (before?.draft === draft) return;
    const written = new Map<string, Written>();
    const keep: TrayKeep = { draft, changed: (items) => this.#write(draft, items, written) };
    const read = before === null ? tray.isEmpty : this.#reading.has(before);
    if (read) this.#reading.add(keep);
    tray.keepIn(keep);
    if (read) this.#track(this.#bringBack(tray, keep, written, before?.draft ?? null));
  }

  /** Once what is attached by now is kept, and what the open drafts had is back. */
  async settled(): Promise<void> {
    await Promise.all(this.#busy);
  }

  #track(work: Promise<void>): void {
    this.#busy.add(work);
    void work.finally(() => this.#busy.delete(work));
  }

  async #bringBack(
    tray: AttachmentTray,
    keep: TrayKeep,
    written: Map<string, Written>,
    movedFrom: string | null,
  ): Promise<void> {
    try {
      if (movedFrom !== null) await this.move(movedFrom, keep.draft);
      const rows = (await this.#ofDraft(keep.draft)).sort(
        (a, b) => a.keptAt - b.keptAt || a.order - b.order,
      );
      if (rows.length === 0 || tray.keep !== keep) return;
      const kept = rows
        .filter((row) => !written.has(row.id))
        .map((row) => ({
          ...row,
          upload: row.upload && this.now() - row.upload.at < UPLOAD_REUSE_MS ? row.upload : null,
        }));
      for (const { id, keptAt, blob, url, upload } of kept) {
        written.set(id, { keptAt, blob, url, uploadId: upload?.uploadId ?? null });
      }
      tray.bringBack(kept);
    } catch {
      // Site data is blocked, or the database can't be read: the message starts without them.
    } finally {
      this.#reading.delete(keep);
    }
  }

  #write(draft: string, items: readonly TrayItem[], written: Map<string, Written>): void {
    const gone = new Set(written.keys());
    items.forEach((item, order) => {
      // An image nothing here can read is no attachment: its tile only says so.
      if (item.error?.reason === "unreadable" || item.error?.reason === "heic") return;
      gone.delete(item.id);
      const before = written.get(item.id);
      const { blob, url } = item;
      const uploadId = item.upload?.uploadId ?? null;
      if (before && before.blob === blob && before.url === url && before.uploadId === uploadId) {
        return;
      }
      const keptAt = before?.keptAt ?? this.now();
      written.set(item.id, { keptAt, blob, url, uploadId });
      const upload = item.upload && { ...item.upload, at: this.now() };
      if (before && before.blob === blob && before.url === url) {
        void this.#inTurn(() => this.store.change([item.id], { upload })).catch(() => {});
        return;
      }
      const size = item.kind === "image" ? (blob?.size ?? 0) : item.size;
      const row: KeptFile = {
        id: item.id,
        draft,
        install: installId(),
        keptAt,
        order,
        kind: item.kind === "image" ? "image" : "file",
        ...(item.kind === "audio" ? { clip: true } : {}),
        name: item.name,
        size,
        type: item.kind === "image" ? (blob?.type ?? "") : item.type,
        server: item.server,
        blob: size > KEPT_MAX_BYTES ? null : blob,
        url,
        upload,
      };
      this.#track(this.#put(row));
    });
    if (gone.size > 0) {
      for (const id of gone) written.delete(id);
      void this.#inTurn(() => this.store.remove([...gone])).catch(() => {});
    }
  }

  async #put(row: KeptFile): Promise<void> {
    try {
      await this.#inTurn(() => this.store.put(row));
      if (row.blob !== null) await this.sweep();
    } catch {
      // No room for the bytes: the name at least.
      if (row.blob !== null || row.url !== null) {
        await this.#inTurn(() => this.store.put({ ...row, blob: null, url: null })).catch(() => {});
      }
    }
  }

  /** Files what `from` holds under `to`: a draft parked while no composer has it open. */
  move(from: string, to: string): Promise<void> {
    return this.#inTurn(async () => {
      const rows = await this.store.ofDraft(from);
      await this.store.change(
        rows.map((row) => row.id),
        { draft: to },
      );
    });
  }

  /** Whether anything is kept for a draft, also one whose composer has not been open on this page. */
  async holds(draft: string): Promise<boolean> {
    return (await this.#ofDraft(draft)).length > 0;
  }

  /** A draft's rows, without those of another data root. */
  async #ofDraft(draft: string): Promise<KeptFile[]> {
    const rows = await this.#inTurn(() => this.store.ofDraft(draft));
    return rows.filter((row) => row.install === installId());
  }

  /** Drops a draft that was sent, discarded, or whose conversation was deleted. */
  forget(draft: string): Promise<void> {
    return this.#inTurn(async () => {
      await this.store.remove((await this.store.ofDraft(draft)).map((row) => row.id));
    });
  }

  /** Drops what went with a message, whichever composer still names it. */
  async forgetSent(ids: readonly string[]): Promise<void> {
    if (ids.length > 0) await this.#inTurn(() => this.store.remove(ids));
  }

  /** Drops what the composer of a deleted conversation had, whoever wrote there. */
  forgetSession(sessionId: string): Promise<void> {
    const drafts = `,"session",${JSON.stringify(sessionId)}]`;
    return this.#inTurn(async () => {
      const gone = (await this.store.all()).filter((row) => row.draft.endsWith(drafts));
      if (gone.length > 0) await this.store.remove(gone.map((row) => row.id));
    });
  }

  /** Drops everything: the person signs out of this browser. */
  forgetAll(): Promise<void> {
    return this.#inTurn(async () => {
      await this.store.remove((await this.store.all()).map((row) => row.id));
    });
  }

  /** Keeps within the limits on age and size. */
  sweep(): Promise<void> {
    return this.#inTurn(async () => {
      const now = this.now();
      const install = installId();
      const gone: string[] = [];
      const nameOnly: string[] = [];
      let bytes = 0;
      for (const row of (await this.store.all()).sort((a, b) => b.keptAt - a.keptAt)) {
        const age = now - row.keptAt;
        if (row.install !== install || age > NAME_MAX_AGE_MS) {
          gone.push(row.id);
          continue;
        }
        if (row.blob === null && row.url === null) continue;
        bytes += row.blob?.size ?? row.url?.length ?? 0;
        if (age > KEPT_MAX_AGE_MS || bytes > KEPT_MAX_BYTES) nameOnly.push(row.id);
      }
      if (nameOnly.length > 0) await this.store.change(nameOnly, { blob: null, url: null });
      if (gone.length > 0) await this.store.remove(gone);
    });
  }
}

const browserFiles = new KeptFiles(idbKeptStore());
const ignored = () => {};

/** Keeps `tray`'s attachments under `draft` in this browser, and brings back what it had. */
export function keepFiles(tray: AttachmentTray, draft: string): void {
  browserFiles.attach(tray, draft);
}
export const filesSettled = (): Promise<void> => browserFiles.settled();

/** Whether this browser keeps anything for `draft`; false where it can't say. */
export function holdsKeptFiles(draft: string): Promise<boolean> {
  return browserFiles.holds(draft).catch(() => false);
}
export function moveKeptFiles(from: string, to: string): void {
  browserFiles.move(from, to).catch(ignored);
}
export function forgetKeptFiles(draft: string): void {
  browserFiles.forget(draft).catch(ignored);
}
export function forgetSentFiles(ids: readonly string[]): void {
  browserFiles.forgetSent(ids).catch(ignored);
}
export function forgetSessionFiles(sessionId: string): Promise<void> {
  return browserFiles.forgetSession(sessionId).catch(ignored);
}
export function forgetAllKeptFiles(): void {
  browserFiles.forgetAll().catch(ignored);
}
/** Once per page: the limits, also for drafts nobody opens. */
export function sweepKeptFiles(): void {
  browserFiles.sweep().catch(ignored);
}

/** The draft of a conversation's composer, as its files are kept under. */
export const sessionFilesDraft = (userId: string, sessionId: string): string =>
  JSON.stringify([userId, "session", sessionId]);

/** The same files on the page that a deleted conversation leaves, which `forgetSession` spares. */
export const leftFilesDraft = (userId: string, sessionId: string): string =>
  JSON.stringify([userId, "left", sessionId]);
