/**
 * Takes over the files of unsent messages that a build of before 2026-12-31 kept in this browser,
 * one row per file in a database of its own. It goes once nobody updates from such a build.
 */
import type { KeptDraft, KeptFile } from "./kept-files";

const DATABASE = "penguin.keptFiles";
const FILES = "files";

/** What of an older row still counts. */
interface OlderRow {
  id: string;
  draft: string;
  install: string | null;
  keptAt: number;
  order: number;
  kind: KeptFile["kind"];
  /** An audio clip that was kept as a `file`. */
  clip?: boolean;
  name: string;
  server: string | null;
  /** Both null: only the name was left, and there is nothing to bring back. */
  blob: Blob | null;
  url: string | null;
}

const settled = (transaction: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB"));
  });

/** Longer than a database takes to open, shorter than anyone waits for their files. */
const OPEN_MS = 1000;

/**
 * The older database, or null where there is none: asking for it must not make it. While a window
 * of the older build is open, a deletion waits for that window, and this would wait with it.
 */
const openOlder = (): Promise<IDBDatabase | null> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE);
    let isNew = false;
    let isLate = false;
    const timer = setTimeout(() => {
      isLate = true;
      resolve(null);
    }, OPEN_MS);
    request.onupgradeneeded = () => {
      isNew = true;
      request.transaction!.abort();
    };
    request.onsuccess = () => {
      clearTimeout(timer);
      if (isLate) request.result.close();
      else resolve(request.result);
    };
    request.onerror = () => {
      clearTimeout(timer);
      if (isNew) resolve(null);
      else reject(request.error);
    };
  });

/**
 * Writes every older row into `store` of `database`, in front of what the same message keeps there
 * by now, and only then empties the older one. Cut short in between, the next start does it again:
 * a file that is there already is known by its id.
 */
export async function takeOverOlder(database: IDBDatabase, store: string): Promise<void> {
  const older = await openOlder();
  if (older === null) return;
  try {
    const read = older.transaction(FILES).objectStore(FILES).getAll() as IDBRequest<OlderRow[]>;
    await settled(read.transaction!);
    const drafts = new Map<string, KeptDraft>();
    for (const row of read.result.sort((a, b) => a.keptAt - b.keptAt || a.order - b.order)) {
      const { id, draft, install, keptAt, kind, clip, name, server } = row;
      const content = row.blob ?? row.url;
      if (content === null) continue;
      const before = drafts.get(draft);
      // One message has the files of one data root: the latest.
      const files = before?.install === install ? before.files : [];
      files.push({ id, kind: clip ? "audio" : kind, name, server, content });
      drafts.set(draft, { draft, install, keptAt, files });
    }
    const write = database.transaction(store, "readwrite");
    const into = write.objectStore(store);
    for (const older of drafts.values()) {
      const there: IDBRequest<KeptDraft | undefined> = into.get(older.draft);
      there.onsuccess = () => {
        const now = there.result;
        if (now === undefined) into.put(older);
        else if (now.install === older.install) {
          const missing = older.files.filter(({ id }) => !now.files.some((file) => file.id === id));
          into.put({ ...now, files: [...missing, ...now.files] });
        }
      };
    }
    await settled(write);
    // Emptied first: another window that still has it open would keep it from being deleted.
    const empty = older.transaction(FILES, "readwrite");
    empty.objectStore(FILES).clear();
    await settled(empty);
  } finally {
    older.close();
  }
  indexedDB.deleteDatabase(DATABASE);
}
