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
import { useStore } from "zustand/react";
import { createStore } from "zustand/vanilla";
import {
  DRAFT_SESSION_ID,
  forgetDraftUploads,
  parkDraftUploads,
  randomHex,
  subscribeAccountApplied,
  syncedStorage,
} from "@prismshadow/penguin-web/internal";

import {
  clearDraft,
  draftFromUnknown,
  draftKey,
  loadDraft,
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
subscribeAccountApplied(() => {
  saveTyped();
  draftsStore.setState({ cache: new Map() });
});

/**
 * The injected storage (tests), or the synced one. A store with no storage at all (privacy mode
 * edge) throws on each call, which readEntries and writeEntries already treat as "no drafts".
 */
function storageOf(injected?: DraftStorage): DraftStorage {
  return injected ?? syncedStorage;
}

function readEntries(key: string, storage?: DraftStorage): DraftSessionEntry[] {
  const { cache } = draftsStore.getState();
  const hit = cache.get(key);
  if (hit) return hit;
  const s = storageOf(storage);
  let entries: DraftSessionEntry[] = EMPTY;
  try {
    entries = parseEntries(s.getItem(key));
  } catch {
    entries = EMPTY;
  }
  cache.set(key, entries);
  return entries;
}

function storeEntries(key: string, entries: DraftSessionEntry[], storage?: DraftStorage): void {
  const s = storageOf(storage);
  try {
    if (entries.length === 0) s.removeItem(key);
    else s.setItem(key, JSON.stringify(entries));
  } catch {
    // Quota/private mode: the in-memory copy still serves this tab.
  }
}

function writeEntries(key: string, entries: DraftSessionEntry[], storage?: DraftStorage): void {
  storeEntries(key, entries, storage);
  draftsStore.setState((prev) => ({ cache: new Map(prev.cache).set(key, entries) }));
}

/**
 * Lists with typed text not stored yet. All of a Project's parked drafts are one value, too long
 * to write with each key, so it waits for a pause in the typing, or for the page to go.
 */
const unsaved = new Map<string, { storage: DraftStorage | undefined; titled: boolean }>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;

function saveTyped(): void {
  clearTimeout(saveTimer);
  const lists = [...unsaved];
  unsaved.clear();
  // The sidebar shows only the titles.
  for (const [key, { storage, titled }] of lists)
    (titled ? writeEntries : storeEntries)(key, readEntries(key, storage), storage);
}

if (typeof window !== "undefined") {
  // Out of sight, a page can be ended without a word.
  for (const leave of ["pagehide", "visibilitychange"]) window.addEventListener(leave, saveTyped);
}

/** Reactive list of a user × Project's parked drafts, newest first (EMPTY constant when signed out / none). */
export function useDraftSessions(
  userId: string | null,
  projectId: string | null,
): DraftSessionEntry[] {
  return useStore(draftsStore, () =>
    userId && projectId ? readEntries(draftSessionsKey(userId, projectId)) : EMPTY,
  );
}

const randomDraftId = (): string => `draft-${randomHex(8)}`;

/**
 * Moves the ACTIVE new-chat draft into the parked list when it holds typed text;
 * returns the new entry's id, or null when there was nothing worth parking. The active
 * slot keeps only the model carry-over (mirroring discardDraft on a successful send).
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
): string | null {
  const activeKey = draftKey(userId, projectId);
  // A defaulted parameter only evaluates `localStorage` when the argument is undefined,
  // which never happens outside a browser (tests always inject a storage).
  const draft = loadDraft(activeKey, storage);
  if (!draft.text || draft.text.trim() === "") return null;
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
  const entries = [entry, ...readEntries(key, storage)];
  parkDraftUploads(userId, projectId, entry.id);
  for (const dropped of entries.slice(MAX_DRAFTS))
    forgetDraftUploads(userId, projectId, dropped.id);
  writeEntries(key, entries.slice(0, MAX_DRAFTS), storage);
  if (draft.modelRef) saveDraft(activeKey, { modelRef: draft.modelRef }, storage);
  else clearDraft(activeKey, storage);
  return entry.id;
}

/** One parked entry by id, or null. */
export function getDraftSession(
  userId: string,
  projectId: string,
  id: string,
  storage?: DraftStorage,
): DraftSessionEntry | null {
  return readEntries(draftSessionsKey(userId, projectId), storage).find((e) => e.id === id) ?? null;
}

/** Replaces a parked entry's content in place (savedAt untouched — edits don't reorder the list). Unknown ids are a no-op: the entry was deleted elsewhere. */
export function saveDraftSession(
  userId: string,
  projectId: string,
  id: string,
  draft: DraftCache,
  storage?: DraftStorage,
): void {
  const key = draftSessionsKey(userId, projectId);
  const entries = readEntries(key, storage);
  const old = entries.find((e) => e.id === id);
  if (!old) return;
  const entry = { ...old, draft };
  draftsStore.getState().cache.set(
    key,
    entries.map((e) => (e === old ? entry : e)),
  );
  const titled = draftSessionTitle(entry) !== draftSessionTitle(old);
  unsaved.set(key, { storage, titled: titled || unsaved.get(key)?.titled === true });
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveTyped, 300);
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
  const entries = readEntries(key, storage);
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
