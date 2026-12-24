/**
 * This browser's cache of what the account keeps on the server — the Settings pages'
 * preferences and the unsent drafts — and the two signals that tie the cache to the account.
 *
 * The values live where they always did, under their `penguin.*` localStorage keys, because the
 * first frame needs them synchronously: the pre-paint script reads the theme from there, and a
 * composer mounts with its draft from there. What changed is who owns them. The account's copy
 * on the server is the truth; the cache is what this browser last knew of it (sync.ts).
 *
 * So there are two directions, and this module is the seam between them:
 *   - A user edit goes through {@link writeCached} (a preference) or {@link syncedStorage} (a
 *     draft), which write the cache and report the key, so sync.ts can carry it to the account.
 *   - The account's values are written into the cache by sync.ts directly, never through these
 *     two — a value that came from the account must not be reported back to it — and then
 *     {@link noteAccountApplied} tells every holder of an in-memory copy to read the cache again.
 *
 * A leaf: it imports nothing of the app that imports it, so the stores that report through it and the sync
 * module that listens can both import it without a cycle.
 */

import { versionsOf, type Versions } from "./versions";

type Listener<T> = (value: T) => void;
/** `before` is what a draft's key held until this write; a preference's isn't told. */
type WriteListener = (key: string, before: string | null) => void;

const writeListeners = new Set<WriteListener>();
const appliedListeners = new Set<Listener<void>>();

/**
 * Hears every cached key a user edit writes or removes: of a draft just before, for another window
 * can answer the words as soon as they are there. Returns the unsubscribe.
 */
export function subscribeCachedWrites(listener: WriteListener): () => void {
  writeListeners.add(listener);
  return () => void writeListeners.delete(listener);
}

function noteWrite(key: string, before: string | null = null): void {
  for (const listener of [...writeListeners]) listener(key, before);
}

/**
 * Writes (or, with null, removes) a cached preference as a user edit. The storage call is made
 * as it is — a full quota or blocked site data throws to the caller, which already decides what
 * a failed write means for its control — and only a write that happened is reported.
 */
export function writeCached(key: string, value: string | null): void {
  if (value === null) localStorage.removeItem(key);
  else localStorage.setItem(key, value);
  noteWrite(key);
}

/** What an emptied draft holds for a moment before it goes, beside the versions that went. */
const EMPTIED = "emptied";

/**
 * Whether `stored` is a draft that is being emptied: the versions that went with it, or true when
 * it doesn't say, as with a page that knows of none.
 */
export function emptiedOf(stored: string | null): Versions | boolean {
  if (stored === "null") return true;
  if (stored === null || !stored.startsWith(`{"${EMPTIED}":`)) return false;
  return versionsOf({ v: (JSON.parse(stored) as Record<string, unknown>)[EMPTIED] }) ?? true;
}

/** The versions in a stored draft's text. */
export function storedVersions(stored: string | null): Versions | undefined {
  try {
    return versionsOf(JSON.parse(stored ?? "null"));
  } catch {
    return undefined;
  }
}

/**
 * Removes a draft that was sent or emptied. The other windows of this browser hear that from the
 * value it has last: one that only goes away has lost its conversation, and a page that still
 * shows its words keeps them. A page of an earlier version knows the plain "null" alone.
 */
export function emptyCached(key: string): void {
  const went = storedVersions(localStorage.getItem(key));
  if (went) localStorage.setItem(key, JSON.stringify({ [EMPTIED]: went }));
  localStorage.setItem(key, "null");
  localStorage.removeItem(key);
}

/** Forgets the draft of something that was deleted; see {@link emptyCached}. */
export function forgetCachedDraft(key: string): void {
  try {
    const before = localStorage.getItem(key);
    if (before === null) return;
    noteWrite(key, before);
    localStorage.removeItem(key);
  } catch {
    // Blocked site data: there is no draft either.
  }
}

/**
 * The storage the draft modules read and write through: `localStorage`, with every write and
 * removal that changes something reported: a page writes its draft on many occasions, and one that
 * says what is there already is no edit. Resolved on each call rather than captured, because merely touching
 * `localStorage` throws where site data is blocked — the callers already catch that.
 */
export const syncedStorage: Pick<Storage, "getItem" | "setItem" | "removeItem"> = {
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => {
    const before = localStorage.getItem(key);
    if (before === value) return;
    noteWrite(key, before);
    localStorage.setItem(key, value);
  },
  removeItem: (key) => {
    const before = localStorage.getItem(key);
    if (before === null || emptiedOf(before) !== false) return;
    noteWrite(key, before);
    emptyCached(key);
  },
};

/**
 * Hears that the account's values were just written into this browser's cache: anything holding
 * a copy of a cached value in memory reads it again. Returns the unsubscribe.
 */
export function subscribeAccountApplied(listener: () => void): () => void {
  appliedListeners.add(listener);
  return () => void appliedListeners.delete(listener);
}

/** Called by sync.ts after it wrote the account's values into the cache. */
export function noteAccountApplied(): void {
  for (const listener of [...appliedListeners]) listener();
}
