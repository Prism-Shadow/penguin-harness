/**
 * Parked draft conversations ("email drafts" for new chats), localStorage-backed like the
 * active draft cache (draft-cache.ts) and keyed per "user × Project" (#68 — same
 * cross-account isolation).
 *
 * Clicking "New chat" while the ACTIVE new-chat draft holds typed text no longer leaves
 * that text invisibly parked in the cache: parkActiveDraft moves it into this list, the
 * sidebar shows it as a draft conversation row (route `/chat/<draft-id>`), and opening
 * the row resumes the full draft — selections included — ready to send anytime. Sending
 * or deleting removes the entry; the ACTIVE draft slot (draftKey) keeps only the model
 * carry-over, so the next new chat starts empty on the same model
 * (switch-becomes-default, exactly like a successful send).
 *
 * Ids are `draft-<8 hex>`: real Session ids start with `session-` and the new-chat route
 * uses the literal `new`, so the chat route dispatches on the prefix alone.
 *
 * The in-memory copy is a module-level store so the sidebar list
 * and the draft page react to every mutation in this tab; parseDraft validates each
 * entry's content field-by-field on load, exactly like the caches it mirrors. Like the active
 * draft, the list follows the account (lib/account-sync): writes go through the synced storage,
 * and the in-memory copy is dropped whenever the account's drafts are written into the cache.
 */
import { useEffect } from "react";
import { useStore } from "zustand/react";
import { createStore } from "zustand/vanilla";
import {
  DRAFT_SESSION_ID,
  forgetDraftUploads,
  parkDraftUploads,
  randomHex,
  subscribeAccountApplied,
  syncedStorage,
  watchCached,
} from "@prismshadow/penguin-web/internal";

import {
  asStored,
  clearDraft,
  draftFromUnknown,
  draftKey,
  loadDraft,
  noteDraftMark,
  saveDraft,
  type DraftCache,
  type DraftStorage,
} from "./draft-cache";

export interface DraftSessionEntry {
  /** Route id (`draft-<8 hex>`). */
  id: string;
  /** Park time (ISO) — the list's stable sort key; content edits don't reorder rows. */
  savedAt: string;
  draft: DraftCache;
}

/** Storage key for one user × Project's parked drafts (a JSON array of entries). */
export const draftSessionsKey = (userId: string, projectId: string): string =>
  `penguin.chatDrafts.${userId}.${projectId}`;

/**
 * Route id for a draft chat (`/chat/new`), declared in the server's API contract so the desktop
 * tray opens the same route: the Session is only created once **the first message is sent**
 * (once created, the model is locked into its meta). Parked draft conversations' route ids start
 * with `draft-`.
 */
export { DRAFT_SESSION_ID };

/** Parked-draft route id (`/chat/draft-…` — a draft conversation row in the sidebar list), or null. */
export const parkedDraftIdOf = (routeSessionId: string | null): string | null =>
  routeSessionId !== null && routeSessionId.startsWith("draft-") ? routeSessionId : null;

/** Newest-first cap: localStorage is shared budget, and fifty abandoned drafts is already hoarding. */
const MAX_DRAFTS = 50;

/**
 * Fired (synchronously) by parkActiveDraft before it reads the active cache: a mounted
 * draft page flushes its debounce-pending text on this event, so the park never captures
 * a keystroke-stale cache and the page's unmount flush never resurrects parked text.
 */
export const DRAFT_FLUSH_EVENT = "penguin:draft-flush";

function parseEntries(raw: string | null): DraftSessionEntry[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: DraftSessionEntry[] = [];
    for (const item of parsed) {
      if (typeof item !== "object" || item === null) continue;
      const o = item as Record<string, unknown>;
      if (typeof o.id !== "string" || !o.id.startsWith("draft-")) continue;
      out.push({
        id: o.id,
        savedAt: typeof o.savedAt === "string" ? o.savedAt : "",
        draft: draftFromUnknown(o.draft),
      });
    }
    return out;
  } catch {
    return [];
  }
}

// —— Module-level store: storage key → entries, every subscriber re-renders on change ——

// The Map doubles as the lazy parse cache: readEntries seeds a missing key IN PLACE (no new
// reference, no notification — it may run inside a render via useDraftSessions' selector),
// while writeEntries swaps in a new Map so subscribers are notified.
const draftsStore = createStore<{ cache: Map<string, DraftSessionEntry[]> }>(() => ({
  cache: new Map(),
}));
const EMPTY: DraftSessionEntry[] = [];

// The account's drafts were written into the cache: every list is read from it again.
subscribeAccountApplied(() => draftsStore.setState({ cache: new Map() }));

/**
 * The injected storage (tests), or the synced one. A store with no storage at all (privacy mode
 * edge) throws on each call, which readEntries and writeEntries already treat as "no drafts".
 */
function storageOf(injected?: DraftStorage): DraftStorage {
  return injected ?? syncedStorage;
}

/** Lists the browser had no room for: the in-memory copy is all there is of them. */
const unstored = new Set<string>();

function readEntries(key: string, storage?: DraftStorage): DraftSessionEntry[] {
  const { cache } = draftsStore.getState();
  const hit = cache.get(key);
  if (hit) return hit;
  const entries = storedEntries(key, storage);
  cache.set(key, entries);
  return entries;
}

/** The list to change: as it is stored now, or another window's changes since would be undone. */
function storedEntries(key: string, storage?: DraftStorage): DraftSessionEntry[] {
  if (unstored.has(key)) return draftsStore.getState().cache.get(key) ?? EMPTY;
  try {
    return parseEntries(storageOf(storage).getItem(key));
  } catch {
    return EMPTY;
  }
}

function writeEntries(key: string, entries: DraftSessionEntry[], storage?: DraftStorage): void {
  const s = storageOf(storage);
  unstored.delete(key);
  try {
    if (entries.length === 0) s.removeItem(key);
    else
      s.setItem(
        key,
        JSON.stringify(entries.map((entry) => ({ ...entry, draft: asStored(entry.draft) }))),
      );
  } catch {
    // Quota/private mode: the in-memory copy still serves this tab.
    unstored.add(key);
  }
  draftsStore.setState((prev) => ({ cache: new Map(prev.cache).set(key, entries) }));
}

/** The next reader reads the list again. */
const dropList = (key: string): void =>
  draftsStore.setState(({ cache }) => {
    const others = new Map(cache);
    others.delete(key);
    return { cache: others };
  });

/** Reactive list of a user × Project's parked drafts, newest first (EMPTY constant when signed out / none). */
export function useDraftSessions(
  userId: string | null,
  projectId: string | null,
): DraftSessionEntry[] {
  const key = userId && projectId ? draftSessionsKey(userId, projectId) : null;
  // Another window parked, sent or deleted one.
  useEffect(() => (key === null ? undefined : watchCached(key, () => dropList(key))), [key]);
  return useStore(draftsStore, () => (key === null ? EMPTY : readEntries(key)));
}

const randomDraftId = (): string => `draft-${randomHex(8)}`;

/**
 * Moves the ACTIVE new-chat draft into the parked list when it holds typed text (with `files`,
 * also when it holds files alone: something else is about to fill the slot);
 * returns the new entry's id, or null when there was nothing worth parking. The active
 * slot keeps only the model carry-over (mirroring discardDraft on a successful send).
 * Dispatches DRAFT_FLUSH_EVENT first so a mounted draft page's debounce-pending
 * keystrokes reach the cache before it is read.
 *
 * A prompt a "Create with AI" surface composed (`aiPrefill`, draft-cache.ts) is text nobody
 * typed: it is dropped rather than parked, so it never turns up in the sidebar as a draft
 * conversation the user has to recognise and delete. Dropping — rather than leaving it in
 * place — is what keeps the slot this function is vacating actually vacated: every caller goes
 * on to land on a fresh new-chat draft, which would otherwise read the stale prompt back.
 */
export function parkActiveDraft(
  userId: string,
  projectId: string,
  storage?: DraftStorage,
  { files = false }: { files?: boolean } = {},
): string | null {
  if (!storage && typeof window !== "undefined") {
    window.dispatchEvent(new Event(DRAFT_FLUSH_EVENT));
  }
  const activeKey = draftKey(userId, projectId);
  // A defaulted parameter only evaluates `localStorage` when the argument is undefined,
  // which never happens outside a browser (tests always inject a storage).
  const draft = loadDraft(activeKey, storage);
  const written = draft.text !== undefined && draft.text.trim() !== "";
  if (!written && !files) return null;
  if (draft.aiPrefill) {
    if (draft.modelRef) saveDraft(activeKey, { modelRef: draft.modelRef }, storage);
    else clearDraft(activeKey, storage);
    return null;
  }
  const key = draftSessionsKey(userId, projectId);
  const entry: DraftSessionEntry = {
    id: randomDraftId(),
    savedAt: new Date().toISOString(),
    draft,
  };
  const entries = [entry, ...storedEntries(key, storage)];
  parkDraftUploads(userId, projectId, entry.id);
  for (const dropped of entries.slice(MAX_DRAFTS))
    forgetDraftUploads(userId, projectId, dropped.id);
  writeEntries(key, entries.slice(0, MAX_DRAFTS), storage);
  if (draft.modelRef) saveDraft(activeKey, { modelRef: draft.modelRef }, storage);
  else clearDraft(activeKey, storage);
  return entry.id;
}

/** The newest parked entry that passes `test`, or null. */
export function findDraftSession(
  userId: string,
  projectId: string,
  test: (entry: DraftSessionEntry) => boolean,
  storage?: DraftStorage,
): DraftSessionEntry | null {
  return storedEntries(draftSessionsKey(userId, projectId), storage).find(test) ?? null;
}

/** What stands of a parked draft, as JSON text; null for nothing. */
export function storedDraftSession(userId: string, projectId: string, id: string): string | null {
  const entry = storedEntries(draftSessionsKey(userId, projectId)).find((e) => e.id === id);
  return entry === undefined ? null : JSON.stringify(asStored(entry.draft));
}

/** One parked entry by id, or null. */
export function getDraftSession(
  userId: string,
  projectId: string,
  id: string,
  storage?: DraftStorage,
): DraftSessionEntry | null {
  return findDraftSession(userId, projectId, (e) => e.id === id, storage);
}

/**
 * Replaces a parked entry's content in place (savedAt untouched — edits don't reorder the list). An
 * unknown id was sent or deleted elsewhere: a no-op without words, else its box holds some that
 * nobody took away, and it is listed again.
 */
export function saveDraftSession(
  userId: string,
  projectId: string,
  id: string,
  draft: DraftCache,
  storage?: DraftStorage,
): void {
  noteDraftMark(draft);
  storeDraftSession(userId, projectId, id, draft, storage);
}

/** The same without a word about the message that is leaving it. */
export function storeDraftSession(
  userId: string,
  projectId: string,
  id: string,
  next: DraftCache,
  storage?: DraftStorage,
): void {
  const key = draftSessionsKey(userId, projectId);
  const entries = storedEntries(key, storage);
  const draft = draftFromUnknown(next);
  if (!entries.some((e) => e.id === id)) {
    if (!draft.text?.trim()) return;
    const entry = { id, savedAt: new Date().toISOString(), draft };
    writeEntries(key, [entry, ...entries].slice(0, MAX_DRAFTS), storage);
    return;
  }
  writeEntries(
    key,
    entries.map((e) => (e.id === id ? { ...e, draft } : e)),
    storage,
  );
}

/** Drops a parked entry (sent or deleted). Idempotent. */
export function removeDraftSession(
  userId: string,
  projectId: string,
  id: string,
  storage?: DraftStorage,
): void {
  forgetDraftUploads(userId, projectId, id);
  const key = draftSessionsKey(userId, projectId);
  const entries = storedEntries(key, storage);
  if (!entries.some((e) => e.id === id)) return;
  writeEntries(
    key,
    entries.filter((e) => e.id !== id),
    storage,
  );
}

/** Row title: the first non-empty line of the draft text, capped (the row truncates further via CSS). */
export function draftSessionTitle(entry: DraftSessionEntry): string {
  const line = (entry.draft.text ?? "")
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l !== "");
  return (line ?? "").slice(0, 80);
}
