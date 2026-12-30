/**
 * The attachments of unsent messages in this browser's IndexedDB, one record per message, so that
 * they come back with the text after a reload (draft-uploads.ts writes and reads them).
 */
import { takeOverOlder } from "./kept-files-older";
import type { ImageQuality } from "./image-plan";
import type { UploadKind } from "./stage-upload";

export interface KeptFile {
  /** The same in every tab that has the message open. */
  id: string;
  kind: UploadKind | "audio";
  name: string;
  /** The server it uploads to. */
  server: string | null;
  /** The bytes to send, or the URL a recalled message came back with. */
  content: Blob | string;
  /** For a picture as it was picked: how its copy to send is made. */
  quality?: ImageQuality | undefined;
}

export interface KeptDraft {
  draft: string;
  /** The data root the draft belongs to (INSTALL_ID_KEY). */
  install: string | null;
  keptAt: number;
  files: KeptFile[];
}

const DRAFTS = "drafts";
let database: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("penguin.draftFiles", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(DRAFTS, { keyPath: "draft" });
    request.onerror = () => reject(request.error ?? new Error("IndexedDB"));
    request.onsuccess = () => {
      // Clearing the site's data closes it: the next call opens it again.
      request.result.onclose = () => (database = null);
      resolve(request.result);
    };
  });
}

/** The database, with what an older build kept: read first, so that no draft opens without it. */
async function opened(): Promise<IDBDatabase> {
  const drafts = await open();
  // What fails stays where it is, for the next start.
  await takeOverOlder(drafts, DRAFTS).catch(() => undefined);
  return drafts;
}

/** Runs `work` in one transaction; IndexedDB carries them out in the order they were asked for. */
async function inStore<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const transaction = (await (database ??= opened())).transaction(DRAFTS, mode);
  const request = work(transaction.objectStore(DRAFTS));
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB"));
  });
}

export const readKept = (draft: string) =>
  inStore<KeptDraft | undefined>("readonly", (store) => store.get(draft));

/** Adds the files to those the message has, which another tab may have changed, or renews them. */
export const putKept = (kept: KeptDraft) =>
  inStore("readwrite", (store) => {
    const read: IDBRequest<KeptDraft | undefined> = store.get(kept.draft);
    read.onsuccess = () => {
      const files = new Map([...(read.result?.files ?? []), ...kept.files].map((f) => [f.id, f]));
      store.put({ ...kept, files: [...files.values()] });
    };
    return read;
  });

export const moveKept = (from: string, to: string) =>
  inStore("readwrite", (store) => {
    const read: IDBRequest<KeptDraft | undefined> = store.get(from);
    read.onsuccess = () => {
      if (!read.result) return;
      store.put({ ...read.result, draft: to });
      store.delete(from);
    };
    return read;
  });

/** Drops the files for which `gone` says so, and a message with none left. */
export const dropKept = (gone: (kept: KeptDraft, file: KeptFile) => boolean) =>
  inStore("readwrite", (store) => {
    const each = store.openCursor();
    each.onsuccess = () => {
      if (!each.result) return;
      const kept = each.result.value as KeptDraft;
      const files = kept.files.filter((file) => !gone(kept, file));
      if (files.length === 0) each.result.delete();
      else if (files.length < kept.files.length)
        each.result.update({ ...kept, files, keptAt: Date.now() });
      each.result.continue();
    };
    return each;
  });
