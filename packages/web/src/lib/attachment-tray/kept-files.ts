/**
 * The attachments of unsent messages in this browser's IndexedDB, one record per attachment, so
 * that they come back with the text after a reload (draft-uploads.ts writes and reads them).
 */
import type { TrayAudio, TrayItem } from "./tray";

export interface KeptFile {
  /** The item's own id: the same in every tab, and in the order the items were attached. */
  id: string;
  /** The message it is attached to. */
  draft: string;
  /** The data root that message belongs to (INSTALL_ID_KEY). */
  install: string | null;
  keptAt: number;
  item: TrayItem | TrayAudio;
}

const FILES = "files";
let database: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("penguin.draftFiles", 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore(FILES, { keyPath: "id" }).createIndex("draft", "draft");
    request.onerror = () => reject(request.error ?? new Error("IndexedDB"));
    request.onsuccess = () => {
      // Clearing the site's data closes it: the next call opens it again.
      request.result.onclose = () => (database = null);
      resolve(request.result);
    };
  });
}

/** Runs `work` in one transaction; IndexedDB carries them out in the order they were asked for. */
async function inStore<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore, transaction: IDBTransaction) => IDBRequest<T> | void,
): Promise<T | undefined> {
  const transaction = (await (database ??= open())).transaction(FILES, mode);
  const request = work(transaction.objectStore(FILES), transaction);
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve(request?.result);
    transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB"));
  });
}

export const readKept = (draft: string): Promise<KeptFile[] | undefined> =>
  inStore("readonly", (store) => store.index("draft").getAll(draft));

export const putKept = (file: KeptFile) => inStore("readwrite", (store) => store.put(file));

/** Committed at once, since a page is often reloaded right after a send, which would cut it off. */
export const deleteKept = (ids: readonly string[]) =>
  inStore("readwrite", (store, transaction) => {
    for (const id of ids) store.delete(id);
    transaction.commit();
  });

/** Changes every file, or deletes those `change` answers null for. */
export const changeKept = (change: (file: KeptFile) => KeptFile | null) =>
  inStore("readwrite", (store) => {
    const each = store.openCursor();
    each.onsuccess = () => {
      if (!each.result) return;
      const file = each.result.value as KeptFile;
      const next = change(file);
      if (next === null) each.result.delete();
      else if (next !== file) each.result.update(next);
      each.result.continue();
    };
  });
