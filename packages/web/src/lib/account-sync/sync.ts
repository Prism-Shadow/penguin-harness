/**
 * Keeping this browser's cache (cache.ts) and the account's copy on the server in step: the
 * Settings pages' preferences (prefs.ts) and the unsent drafts (drafts.ts).
 *
 * THE ACCOUNT IS THE TRUTH; THE CACHE IS FOR THE FIRST FRAME. On sign-in — a page load with a
 * session, or a login — {@link startAccountSync} reads the account's preferences and drafts and
 * writes them into the cache before the signed-in app renders (the auth provider waits for it),
 * so the theme does not flash and every composer mounts with the account's draft. The server's
 * imported theme packs are read beside them (theme-packs.ts), so a stored pack is linked in the
 * same render that adopts the account's choice of it. The wait is bounded: past
 * {@link SYNC_WAIT_MS} the app renders from the cache as it stands, and what arrives later is taken
 * in then. From then on an edit is written to the cache at once — typing never waits on the network
 * — and carried to the account a moment later, batched. Of a preference the last write wins; a
 * draft can be written on two devices, and draft-sync.ts says how they come together.
 *
 * AN EDIT THE ACCOUNT HAS NOT ACKNOWLEDGED IS PENDING, and pending survives a reload: a preference's
 * name is journaled in the cache (`penguin.syncPending.<user>`), so the next sign-in keeps the
 * cached value instead of overwriting it with the account's older one, and sends it again. That is
 * what makes "the account wins" safe offline and across a crash.
 *
 * THE ONE-TIME IMPORT. Before this, preferences and drafts lived only in the browser. The first
 * sign-in on a browser after the upgrade hands them to the account: its preferences when the
 * account holds none yet (marker `penguin.prefsImported`, one per browser, so a second account
 * signing in on the same browser never receives the first one's), and the user's drafts the
 * account does not have (marker `penguin.draftsImported.<user>`). Both markers are install-scoped
 * (lib/install-scope.ts), so a browser pointed at a wiped data root imports again rather than
 * resetting everything to defaults. Remove the import — the two markers, `importing` in
 * prefs.ts and drafts.ts, and their tests — in 0.3.0 (changelog
 * 2026-10-26-backward-compatibility).
 */
import type { DraftsResponse, UiPrefs } from "@prismshadow/penguin-server/api";
import * as api from "../../api/endpoints";
import { subscribeUserEvents } from "../amsp/user-events";
import { ApiError } from "../../api/client";
import { noteAccountApplied, rawGet, rawSet, subscribeCachedWrites } from "./cache";
import { DraftSync, refusedForGood, type Leaving } from "./draft-sync";
import { readThemePacks } from "./theme-packs";
import {
  BACKGROUND_IMAGE,
  BACKGROUND_IMAGE_ID_KEY,
  BACKGROUND_IMAGE_KEY,
  SYNCED_PREFS,
  pendingPrefOfKey,
  planPrefs,
} from "./prefs";
import type { PendingPref } from "./prefs";

/** How long the signed-in app waits for the account before it renders from the cache. */
export const SYNC_WAIT_MS = 3000;
/** How long a preference edit waits for company before it is sent. */
export const PREF_FLUSH_MS = 400;
/** How long a draft edit waits for company: drafts change as fast as someone types. */
export const DRAFT_FLUSH_MS = 1000;
/** Retry delays after a send that did not reach the account, longest last and then repeated. */
const RETRY_MS = [5000, 30000, 120000] as const;

/** This browser has handed its preferences to an account on this data root. */
export const PREFS_IMPORTED_KEY = "penguin.prefsImported";
/** This browser has handed `userId`'s drafts to their account on this data root. */
export const draftsImportedKey = (userId: string): string => `penguin.draftsImported.${userId}`;
/** `userId`'s edits the account has not acknowledged yet. */
export const syncPendingKey = (userId: string): string => `penguin.syncPending.${userId}`;

interface SyncState {
  userId: string;
  /** The account's preferences as the sign-in read them; null until they are there. */
  account: UiPrefs | null;
  /** Preference fields with an unacknowledged edit. */
  prefs: Set<PendingPref>;
  drafts: DraftSync;
  /** Drafts with an edit from a build before 0.2.24, until they are compared with the account's. */
  oldDrafts: string[];
  /** Edits per name, so a send only clears what it carried (an edit during the send stays pending). */
  edits: Map<string, number>;
  timer: ReturnType<typeof setTimeout> | null;
  dueAt: number;
  sending: Promise<void> | null;
  again: boolean;
  failures: number;
}

let state: SyncState | null = null;
/**
 * Preferences changed while nobody was signed in — the language or the theme picked on the login
 * page. Whoever signs in next made that choice, so it becomes their pending edit.
 */
const signedOutEdits = new Set<PendingPref>();

// ------------------------------------------------------------------------ the journal

function readJournal(userId: string): { prefs: PendingPref[]; drafts: string[] } {
  try {
    const parsed = JSON.parse(rawGet(syncPendingKey(userId)) ?? "null") as unknown;
    if (typeof parsed !== "object" || parsed === null) return { prefs: [], drafts: [] };
    const { prefs, drafts } = parsed as { prefs?: unknown; drafts?: unknown };
    const strings = (v: unknown): string[] =>
      Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    const known = new Set<string>([BACKGROUND_IMAGE, ...SYNCED_PREFS.map((p) => p.field)]);
    return {
      prefs: strings(prefs).filter((p): p is PendingPref => known.has(p)),
      drafts: strings(drafts),
    };
  } catch {
    return { prefs: [], drafts: [] };
  }
}

function writeJournal(s: SyncState): void {
  const isEmpty = s.prefs.size === 0 && s.oldDrafts.length === 0;
  const journal = { prefs: [...s.prefs], drafts: s.oldDrafts };
  rawSet(syncPendingKey(s.userId), isEmpty ? null : JSON.stringify(journal));
}

// ---------------------------------------------------------------------------- edits

function markEdit(s: SyncState, name: string): void {
  s.edits.set(name, (s.edits.get(name) ?? 0) + 1);
}

/** A user edit of a cached key: track it and schedule the send. */
function onCachedWrite(key: string): void {
  const pref = pendingPrefOfKey(key);
  if (pref !== null) {
    // A new image makes the cached id a lie until the account answers with the new one.
    if (pref === BACKGROUND_IMAGE) rawSet(BACKGROUND_IMAGE_ID_KEY, null);
    if (state === null) {
      signedOutEdits.add(pref);
      return;
    }
    state.prefs.add(pref);
    markEdit(state, `p:${pref}`);
    writeJournal(state);
    schedule(state, PREF_FLUSH_MS);
    return;
  }
  if (state?.drafts.onWrite(key)) schedule(state, DRAFT_FLUSH_MS);
}

subscribeCachedWrites(onCachedWrite);

function schedule(s: SyncState, delayMs: number): void {
  const due = Date.now() + delayMs;
  if (s.timer !== null && s.dueAt <= due) return;
  if (s.timer !== null) clearTimeout(s.timer);
  s.dueAt = due;
  s.timer = setTimeout(() => {
    s.timer = null;
    void send(s);
  }, delayMs);
}

// ----------------------------------------------------------------------------- sending

/** Clears the names a successful send carried, unless they were edited again meanwhile. */
function settle(s: SyncState, sent: ReadonlyMap<string, number>): void {
  for (const [name, edits] of sent) {
    if ((s.edits.get(name) ?? 0) !== edits) continue;
    s.prefs.delete(name.slice(2) as PendingPref);
  }
  writeJournal(s);
}

async function sendPrefs(s: SyncState): Promise<void> {
  const fields = [...s.prefs].filter((f) => f !== BACKGROUND_IMAGE);
  if (fields.length > 0) {
    const sent = new Map(fields.map((f) => [`p:${f}`, s.edits.get(`p:${f}`) ?? 0]));
    const patch: Record<string, unknown> = {};
    for (const pref of SYNCED_PREFS) {
      if (!fields.includes(pref.field)) continue;
      const cached = rawGet(pref.key);
      // A value garbled in the cache clears the account's rather than travelling on.
      patch[pref.field] = cached === null ? null : (pref.toAccount(cached) ?? null);
    }
    try {
      await api.putPrefs(patch as UiPrefs);
      settle(s, sent);
    } catch (err) {
      if (!refusedForGood(err)) throw err;
      settle(s, sent);
    }
  }
  if (s.prefs.has(BACKGROUND_IMAGE)) {
    const sent = new Map([[`p:${BACKGROUND_IMAGE}`, s.edits.get(`p:${BACKGROUND_IMAGE}`) ?? 0]]);
    const image = rawGet(BACKGROUND_IMAGE_KEY);
    try {
      const { imageId } = await api.putBackgroundImage({ image });
      if (rawGet(BACKGROUND_IMAGE_KEY) === image) rawSet(BACKGROUND_IMAGE_ID_KEY, imageId);
      settle(s, sent);
    } catch (err) {
      if (!refusedForGood(err)) throw err;
      settle(s, sent);
    }
  }
}

/** Sends every pending edit; a failure that may pass is retried later, with backoff. */
function send(s: SyncState): Promise<void> {
  if (s.sending !== null) {
    s.again = true;
    return s.sending;
  }
  s.sending = (async () => {
    try {
      await sendPrefs(s);
      await s.drafts.save();
      s.failures = 0;
    } catch (err) {
      // Signed out underneath (401): the journal keeps the edits for the next sign-in.
      if (err instanceof ApiError && err.status === 401) return;
      if (state !== s) return;
      schedule(s, RETRY_MS[Math.min(s.failures, RETRY_MS.length - 1)]!);
      s.failures += 1;
    } finally {
      s.sending = null;
    }
    if (s.again && state === s) {
      s.again = false;
      await send(s);
    }
  })();
  return s.sending;
}

// ---------------------------------------------------------------------------- reading

/**
 * Writes the account's preferences into the cache. Resolves once the account's background image
 * is in too, when the cached one was not it, so the first screen a new browser shows already has
 * the image (the caller's wait bounds this like the reads).
 */
function applyPrefs(s: SyncState, account: UiPrefs): Promise<void> {
  const plan = planPrefs(
    account,
    { getItem: rawGet },
    {
      importing: rawGet(PREFS_IMPORTED_KEY) === null,
      pending: s.prefs,
    },
  );
  for (const [key, value] of plan.cache) rawSet(key, value);
  if (plan.image === "drop") {
    rawSet(BACKGROUND_IMAGE_KEY, null);
    rawSet(BACKGROUND_IMAGE_ID_KEY, null);
  }
  for (const field of plan.upload) {
    s.prefs.add(field);
    markEdit(s, `p:${field}`);
  }
  rawSet(PREFS_IMPORTED_KEY, "1");
  writeJournal(s);
  noteAccountApplied();
  return plan.image === "fetch" ? fetchImage(s) : Promise.resolve();
}

/** The account's image, fetched only when the one cached here is not it. */
async function fetchImage(s: SyncState): Promise<void> {
  try {
    const { image, imageId } = await api.getBackgroundImage();
    // Signed out meanwhile, or an image picked here since: neither may be overwritten.
    if (state !== s || s.prefs.has(BACKGROUND_IMAGE)) return;
    rawSet(BACKGROUND_IMAGE_KEY, image);
    rawSet(BACKGROUND_IMAGE_ID_KEY, image === null ? null : imageId);
    noteAccountApplied();
  } catch {
    // Not this time: the cached image stays, and the next sign-in compares again.
  }
}

async function applyDrafts(s: SyncState, account: DraftsResponse): Promise<void> {
  const importing = rawGet(draftsImportedKey(s.userId)) === null;
  await s.drafts.takeAll(account, { importing, old: new Set(s.oldDrafts) });
  rawSet(draftsImportedKey(s.userId), "1");
  s.oldDrafts = [];
  writeJournal(s);
}

subscribeUserEvents((event) => {
  if (event.type !== "drafts_changed" && event.type !== "resync_required") return;
  const changed = event.type === "drafts_changed" ? event.drafts : null;
  void state?.drafts.onChanged(changed).catch(() => {});
});

/** A message with the words `text` goes out of a cached draft (draft-sync.ts `leave`). */
export function leaveDraft(cacheKey: string, text: string, entryId?: string): Leaving {
  const none = { saved: Promise.resolve(""), postedTo: () => {}, end: () => {} };
  return state?.drafts.leave(cacheKey, text, entryId) ?? none;
}

/**
 * The words of the message that went out of the draft `id`, cached under `cacheKey`, when nobody
 * knows yet whether it was accepted: its page can be gone.
 */
export const messageOut = (cacheKey: string, id: string, entryId?: string): string | undefined =>
  state?.drafts.messageOut(cacheKey, id, entryId);

/** A conversation is deleted, and the draft cached under `cacheKey` with it (draft-sync.ts `forget`). */
export function forgetDraft(cacheKey: string): void {
  if (state === null) rawSet(cacheKey, null);
  else state.drafts.forget(cacheKey);
}

/** Whether a draft is or was cached under `cacheKey`, and did not go with its conversation. */
export const isDraftKnown = (cacheKey: string): boolean => state?.drafts.knows(cacheKey) ?? true;

// ------------------------------------------------------------------------- lifecycle

/**
 * Brings the cache in step with `userId`'s account and starts carrying edits to it. Resolves once
 * both reads are applied or {@link SYNC_WAIT_MS} has passed, whichever is first, to whether the
 * session still stands: false when a read was refused as signed out (401), so the caller does not
 * adopt a user the client has just signed out. Never rejects.
 */
export async function startAccountSync(userId: string): Promise<boolean> {
  stopAccountSync();
  const journal = readJournal(userId);
  const s: SyncState = {
    userId,
    account: null,
    prefs: new Set([...journal.prefs, ...signedOutEdits]),
    drafts: new DraftSync(userId, (ms) => {
      if (state === s) schedule(s, ms);
    }),
    oldDrafts: journal.drafts,
    edits: new Map(),
    timer: null,
    dueAt: 0,
    sending: null,
    again: false,
    failures: 0,
  };
  signedOutEdits.clear();
  state = s;
  writeJournal(s);

  // A read that fails, or answers with something malformed, leaves the cache as it is: the app
  // renders from it, and the next sign-in tries again.
  let signedOut = false;
  const failed = (err: unknown): void => {
    if (err instanceof ApiError && err.status === 401) signedOut = true;
  };
  const prefsRead = api
    .getPrefs()
    .then((res) => {
      if (state !== s) return undefined;
      s.account = res.prefs;
      return applyPrefs(s, res.prefs);
    })
    .catch(failed);
  const draftsRead = s.drafts
    .read()
    .then((res) => (state === s ? applyDrafts(s, res) : undefined))
    .catch(failed);
  // The server's list, not the account's: it never fails the sign-in, and a failed read leaves
  // the cached list standing.
  const themesRead = readThemePacks();
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    Promise.all([prefsRead, draftsRead, themesRead]),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, SYNC_WAIT_MS);
    }),
  ]);
  clearTimeout(timer);
  if (signedOut) {
    if (state === s) stopAccountSync();
    return false;
  }
  if (state === s && (s.prefs.size > 0 || s.drafts.hasEdits)) schedule(s, 0);
  return true;
}

/**
 * What the sign-in read of the account's preferences, for a part of the shell that has to know one
 * in its first frame. Null when the read failed, or was not back within {@link SYNC_WAIT_MS}.
 */
export const accountPrefsRead = (): Readonly<UiPrefs> | null => state?.account ?? null;

/** Notes what a part of the shell wrote to the account itself, so a later mount of it knows. */
export function noteAccountPrefs(written: Partial<UiPrefs>): void {
  if (state !== null && state.account !== null) state.account = { ...state.account, ...written };
}

/** Sends what is pending now (before signing out, or when the page is hidden). Never rejects. */
export async function flushAccountSync(): Promise<void> {
  const s = state;
  if (s === null) return;
  if (s.timer !== null) {
    clearTimeout(s.timer);
    s.timer = null;
  }
  await send(s);
}

/** Stops carrying edits (signed out). The journal stays, for this account's next sign-in here. */
export function stopAccountSync(): void {
  if (state !== null && state.timer !== null) clearTimeout(state.timer);
  state?.drafts.stop();
  state = null;
}

if (typeof document !== "undefined") {
  // Leaving the tab: what is pending goes now rather than after its debounce. The journal
  // covers a page that closes before the send lands.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void flushAccountSync();
  });
}
if (typeof window !== "undefined") {
  window.addEventListener("online", () => void flushAccountSync());
}
