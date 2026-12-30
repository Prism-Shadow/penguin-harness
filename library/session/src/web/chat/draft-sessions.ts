/**
 * Drafts of new conversations that were set aside, as rows in the sidebar (`/chat/draft-…`). New chat
 * parks the text in its box here (`parkActiveDraft`) and starts empty, on the same model. Kept like
 * the draft behind New chat (draft-cache.ts), and also as a list in memory for the sidebar.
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
  /** When it was parked (ISO): edits don't move its row. */
  savedAt: string;
  draft: DraftCache;
}

export const draftSessionsKey = (userId: string, projectId: string): string =>
  `penguin.chatDrafts.${userId}.${projectId}`;

export { DRAFT_SESSION_ID };

/** Parked-draft route id (`/chat/draft-…` — a draft conversation row in the sidebar list), or null. */
export const parkedDraftIdOf = (routeSessionId: string | null): string | null =>
  routeSessionId !== null && routeSessionId.startsWith("draft-") ? routeSessionId : null;

const MAX_DRAFTS = 50;

function parseEntries(raw: string | null): DraftSessionEntry[] {
  const parsed: unknown = JSON.parse(raw ?? "[]");
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap((item: Partial<Record<keyof DraftSessionEntry, unknown>> | null) => {
    if (typeof item?.id !== "string" || !item.id.startsWith("draft-")) return [];
    const savedAt = typeof item.savedAt === "string" ? item.savedAt : "";
    return [{ id: item.id, savedAt, draft: draftFromUnknown(item.draft) }];
  });
}

// Read once per key, in place and without telling anyone: that can happen inside a render. A write
// puts another map there, which draws the readers again.
const draftsStore = createStore<{ cache: Map<string, DraftSessionEntry[]> }>(() => ({
  cache: new Map(),
}));
const EMPTY: DraftSessionEntry[] = [];

// The account's drafts were written into the cache: every list is read from it again.
subscribeAccountApplied(() => {
  saveTyped();
  draftsStore.setState({ cache: new Map() });
});

function readEntries(key: string, storage: DraftStorage = syncedStorage): DraftSessionEntry[] {
  const { cache } = draftsStore.getState();
  const hit = cache.get(key);
  if (hit) return hit;
  let entries = EMPTY;
  try {
    entries = parseEntries(storage.getItem(key));
  } catch {
    // Unreadable: no drafts.
  }
  cache.set(key, entries);
  return entries;
}

function storeEntries(
  key: string,
  entries: DraftSessionEntry[],
  storage: DraftStorage = syncedStorage,
): void {
  try {
    if (entries.length === 0) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(entries));
  } catch {
    // Full, or refused: the list in memory still serves this tab.
  }
}

function writeEntries(key: string, entries: DraftSessionEntry[], storage?: DraftStorage): void {
  storeEntries(key, entries, storage);
  draftsStore.setState((prev) => ({ cache: new Map(prev.cache).set(key, entries) }));
}

/**
 * Lists with typed text not stored yet. All of a Project's parked drafts are one value, too long to
 * write with each key, so it waits for a pause in the typing, or for the page to go.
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

/** The parked drafts, newest first. */
export function useDraftSessions(
  userId: string | null,
  projectId: string | null,
): DraftSessionEntry[] {
  return useStore(draftsStore, () =>
    userId && projectId ? readEntries(draftSessionsKey(userId, projectId)) : EMPTY,
  );
}

/**
 * Parks the draft behind New chat when something is written in it (with `files`, also when it holds
 * files alone), and returns the new entry's id. The slot keeps the model. A prompt that "Create with
 * AI" composed is nobody's words, and goes.
 */
export function parkActiveDraft(
  userId: string,
  projectId: string,
  storage?: DraftStorage,
  { files = false }: { files?: boolean } = {},
): string | null {
  const activeKey = draftKey(userId, projectId);
  const draft = loadDraft(activeKey, storage);
  if (!draft.text?.trim() && !files) return null;
  const emptySlot = () => {
    if (draft.modelRef) saveDraft(activeKey, { modelRef: draft.modelRef }, storage);
    else clearDraft(activeKey, storage);
  };
  if (draft.aiPrefill) {
    emptySlot();
    return null;
  }
  const key = draftSessionsKey(userId, projectId);
  const entry: DraftSessionEntry = {
    id: `draft-${randomHex(8)}`,
    savedAt: new Date().toISOString(),
    draft,
  };
  const entries = [entry, ...readEntries(key, storage)];
  parkDraftUploads(userId, projectId, entry.id);
  for (const dropped of entries.slice(MAX_DRAFTS))
    forgetDraftUploads(userId, projectId, dropped.id);
  // Written in its new place before it leaves the old one.
  writeEntries(key, entries.slice(0, MAX_DRAFTS), storage);
  emptySlot();
  return entry.id;
}

/** The newest parked entry that passes `test`, or null. */
export function findDraftSession(
  userId: string,
  projectId: string,
  test: (entry: DraftSessionEntry) => boolean,
  storage?: DraftStorage,
): DraftSessionEntry | null {
  return readEntries(draftSessionsKey(userId, projectId), storage).find(test) ?? null;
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
 * Writes a parked draft: text with the next pause in the typing, anything else at once. One that
 * has been deleted stays deleted.
 */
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
  const next = entries.map((e) => (e === old ? entry : e));
  if (draft.text === old.draft.text) return writeEntries(key, next, storage);
  draftsStore.getState().cache.set(key, next);
  const titled = draftSessionTitle(entry) !== draftSessionTitle(old);
  unsaved.set(key, { storage, titled: titled || unsaved.get(key)?.titled === true });
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveTyped, 300);
}

/** It was sent or deleted. */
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

/** What its row is called: the first line with words in it. */
export function draftSessionTitle(entry: DraftSessionEntry): string {
  const line = (entry.draft.text ?? "")
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l !== "");
  return (line ?? "").slice(0, 80);
}
