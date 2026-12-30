// The store of kept files as builds before 2026-12-31 wrote it, unchanged (c94bc43109).
/** The rows of kept-files.ts in IndexedDB: one database, one store, an index over the drafts. */
import type { KeptFile, KeptStore } from "./kept-files";

const DATABASE = "penguin.keptFiles";
const FILES = "files";
const BY_DRAFT = "draft";

function answer<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB"));
  });
}

function open(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("no IndexedDB"));
  const request = indexedDB.open(DATABASE, 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore(FILES, { keyPath: "id" }).createIndex(BY_DRAFT, "draft");
  };
  return answer(request);
}

export function idbKeptStore(): KeptStore {
  let database: Promise<IDBDatabase> | null = null;
  const files = async (mode: IDBTransactionMode) => {
    database ??= open();
    const opened = await database;
    // Clearing the site's data closes it: the next call opens it again.
    opened.onclose = () => (database = null);
    return opened.transaction(FILES, mode);
  };
  /** Settles with the transaction, so a write that finds no room says so. */
  const write = async (change: (store: IDBObjectStore) => void): Promise<void> => {
    const transaction = await files("readwrite");
    change(transaction.objectStore(FILES));
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB"));
    });
  };
  return {
    all: async () => answer<KeptFile[]>((await files("readonly")).objectStore(FILES).getAll()),
    ofDraft: async (draft) =>
      answer<KeptFile[]>(
        (await files("readonly")).objectStore(FILES).index(BY_DRAFT).getAll(draft),
      ),
    put: (row) => write((store) => store.put(row)),
    change: (ids, patch) =>
      write((store) => {
        for (const id of ids) {
          const read = store.get(id) as IDBRequest<KeptFile | undefined>;
          read.onsuccess = () => {
            if (read.result) store.put({ ...read.result, ...patch });
          };
        }
      }),
    remove: (ids) => write((store) => ids.forEach((id) => store.delete(id))),
  };
}
