/**
 * Keeping this browser's cache (cache.ts) and the account's copy on the server in step: the
 * Settings pages' preferences (prefs.ts) and the unsent drafts (drafts.ts).
 *
 * THE ACCOUNT IS THE TRUTH; THE CACHE IS FOR THE FIRST FRAME. On sign-in — a page load with a
 * session, or a login — {@link startAccountSync} reads the account's preferences and drafts and
 * writes them into the cache before the signed-in app renders (the auth provider waits for it),
 * so the theme does not flash and every composer mounts with the account's draft. The server's
 * imported theme packs are read beside them (theme-packs.ts), so a stored pack is linked in the
 * same render that adopts the account's choice of it. The wait is
 * bounded: past {@link SYNC_WAIT_MS} the app renders from the cache as it stands, and drafts that
 * arrive later are not applied over composers already on screen (preferences still are: their
 * providers re-read). From then on an edit is written to the cache at once — typing never waits
 * on the network — and carried to the account a moment later, batched; the last write wins.
 *
 * AN EDIT THE ACCOUNT HAS NOT ACKNOWLEDGED IS PENDING, and pending survives a reload: its name is
 * journaled in the cache (`penguin.syncPending.<user>`), so the next sign-in keeps the cached
 * value instead of overwriting it with the account's older one, and sends it again. That is what
 * makes "the account wins" safe offline, across a crash, and for a draft too large for the
 * account (which stays pending, and so stays in the one browser it was typed in).
 *
 * NEW CHAT IS ONE DRAFT FOR EVERY DEVICE, and another device's unsent words in it are never written
 * over: each write names the words it may go over, those of this browser ({@link draftMarksKey}).
 * While the account holds others, words typed here stay pending, in this browser, and are offered
 * again every {@link KEPT_RETRY_MS}; sending them empties only this browser's copy.
 *
 * SEVERAL WINDOWS SHARE ONE CACHE AND ONE JOURNAL, and each has its own state. So when the
 * account's answer arrives, a window leaves alone what the journal names by then (not sent yet)
 * and what the cache holds differently from when it asked (perhaps sent already): both can be
 * newer than the answer. It takes off the journal only what it sent itself.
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
import type { UiPrefs } from "@prismshadow/penguin-server/api";
import {
  DRAFTS_PATCH_MAX_ENTRIES,
  DRAFT_OVER_MAX_MARKS,
  DRAFT_VALUE_MAX_CHARS,
  draftMark,
} from "@prismshadow/penguin-server/api";
import * as api from "../../api/endpoints";
import { ApiError } from "../../api/client";
import { noteAccountApplied, subscribeCachedWrites } from "./cache";
import { readThemePacks } from "./theme-packs";
import { accountKeyOf, accountValueOf, cacheKeyOf, newChatText, planDrafts } from "./drafts";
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
/** How long words typed here wait before the account is asked again whether another device's are gone. */
export const KEPT_RETRY_MS = 30000;
/** Marks of its own words a browser keeps once the account has answered. */
const MARKS_ANSWERED = 3;

/** This browser has handed its preferences to an account on this data root. */
export const PREFS_IMPORTED_KEY = "penguin.prefsImported";
/** This browser has handed `userId`'s drafts to their account on this data root. */
export const draftsImportedKey = (userId: string): string => `penguin.draftsImported.${userId}`;
/** `userId`'s edits the account has not acknowledged yet. */
export const syncPendingKey = (userId: string): string => `penguin.syncPending.${userId}`;
/** Marks of the words this browser put into `userId`'s New chat drafts, or read there. */
export const draftMarksKey = (userId: string): string => `penguin.draftMarks.${userId}`;

interface SyncState {
  userId: string;
  /** The account's preferences as the sign-in read them; null until they are there. */
  account: UiPrefs | null;
  /** Names with an unacknowledged edit: preference fields, and the account's draft keys. */
  prefs: Set<PendingPref>;
  drafts: Set<string>;
  /** Drafts pending since before this browser noted its own words: written as they were then. */
  unmarked: Set<string>;
  /** Edits per name, so a send only clears what it carried (an edit during the send stays pending). */
  edits: Map<string, number>;
  /** Whether drafts that arrive now may still be written into the cache (before the app renders). */
  draftsOpen: boolean;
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

// ----------------------------------------------------------------- raw cache access
// The account's values go into the cache through these, never through cache.ts: a value that
// came from the account must not be reported back to it as an edit.

function rawGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function rawSet(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Quota or blocked site data: the cache misses this value and the next sign-in tries again.
  }
}

/** Every cached key and its value. */
function cachedEntries(): Map<string, string> {
  const out = new Map<string, string>();
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      const value = key === null ? null : localStorage.getItem(key);
      if (key !== null && value !== null) out.set(key, value);
    }
  } catch {
    // Unreadable store: nothing cached.
  }
  return out;
}

// ------------------------------------------------------------------------ the journal

interface Journal {
  prefs: PendingPref[];
  drafts: string[];
}

function readJournal(userId: string): Journal {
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

/** Every unsent edit of this browser: this window's, and those its other windows noted. */
function unsentEdits(s: SyncState): { prefs: Set<PendingPref>; drafts: Set<string> } {
  const journal = readJournal(s.userId);
  return {
    prefs: new Set([...journal.prefs, ...s.prefs]),
    drafts: new Set([...journal.drafts, ...s.drafts]),
  };
}

/** Notes this window's pending edits and drops the `done` ones; other windows' entries stay. */
function writeJournal(s: SyncState, done: readonly string[] = []): void {
  const { prefs, drafts } = unsentEdits(s);
  for (const name of done) {
    if (name.startsWith("p:")) prefs.delete(name.slice(2) as PendingPref);
    else drafts.delete(name.slice(2));
  }
  rawSet(
    syncPendingKey(s.userId),
    prefs.size === 0 && drafts.size === 0
      ? null
      : JSON.stringify({ prefs: [...prefs], drafts: [...drafts] }),
  );
}

// ----------------------------------------------------------- this browser's own words

/** By New chat draft, the marks of the words any tab here put into the account or read there. */
function ownMarks(userId: string): Record<string, string[]> | null {
  try {
    return JSON.parse(rawGet(draftMarksKey(userId)) ?? "null") as Record<string, string[]> | null;
  } catch {
    return null;
  }
}

/**
 * Notes that the account can hold these words as this browser's. An answer leaves only the latest
 * few, for tabs that send at the same time. While answers fail to come those stay in front, since
 * the account can still hold them.
 */
function noteOwn(s: SyncState, key: string, value: unknown, isAnswer: boolean): void {
  const text = newChatText(key, value);
  if (text === null) return;
  const all = ownMarks(s.userId) ?? {};
  const marks = all[key] ?? [];
  if (text === "") all[key] = marks;
  else {
    const mark = draftMark(text);
    if (isAnswer) all[key] = [...marks.filter((m) => m !== mark), mark].slice(-MARKS_ANSWERED);
    else if (!marks.includes(mark)) {
      const sinceThen = marks.slice(MARKS_ANSWERED);
      all[key] = [
        ...marks.slice(0, MARKS_ANSWERED),
        ...sinceThen.slice(MARKS_ANSWERED + 1 - DRAFT_OVER_MAX_MARKS),
        mark,
      ];
    }
  }
  rawSet(draftMarksKey(s.userId), JSON.stringify(all));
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
  if (state === null) return;
  const draftKey = accountKeyOf(key, state.userId);
  if (draftKey === null) return;
  state.drafts.add(draftKey);
  markEdit(state, `d:${draftKey}`);
  writeJournal(state);
  schedule(state, DRAFT_FLUSH_MS);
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

/** Whether a refusal says the request itself is wrong, so sending it again cannot help. */
function refusedForGood(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    err.status >= 400 &&
    err.status < 500 &&
    ![401, 408, 409, 429].includes(err.status)
  );
}

/** Clears the names a successful send carried, unless they were edited again meanwhile. */
function settle(s: SyncState, sent: ReadonlyMap<string, number>): void {
  const done: string[] = [];
  for (const [name, edits] of sent) {
    if ((s.edits.get(name) ?? 0) !== edits) continue;
    done.push(name);
    if (name.startsWith("p:")) s.prefs.delete(name.slice(2) as PendingPref);
    else s.drafts.delete(name.slice(2));
  }
  writeJournal(s, done);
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

async function sendDrafts(s: SyncState): Promise<void> {
  const writes: Array<[key: string, value: unknown]> = [];
  const sent = new Map<string, number>();
  for (const key of s.drafts) {
    const cacheKey = cacheKeyOf(key, s.userId);
    const cached = cacheKey === null ? null : rawGet(cacheKey);
    // Too large for the account: it stays pending, and so stays in this browser.
    if (cached !== null && cached.length > DRAFT_VALUE_MAX_CHARS) continue;
    const value = cached === null ? null : accountValueOf(cached);
    sent.set(`d:${key}`, s.edits.get(`d:${key}`) ?? 0);
    // Not JSON: nothing any browser could restore. Forgotten rather than sent.
    if (value === undefined) continue;
    writes.push([key, value]);
    noteOwn(s, key, value, false);
  }
  for (let at = 0; at < writes.length; at += DRAFTS_PATCH_MAX_ENTRIES) {
    const chunk = writes.slice(at, at + DRAFTS_PATCH_MAX_ENTRIES);
    // Signed out meanwhile: the rest stays in the journal for the next sign-in.
    if (state !== s) return;
    const own = ownMarks(s.userId) ?? {};
    try {
      const answer = await api.patchDrafts({
        drafts: Object.fromEntries(chunk),
        over: Object.fromEntries(
          chunk
            .filter(([key]) => newChatText(key, null) !== null && !s.unmarked.has(key))
            .map(([key]) => [key, own[key] ?? []]),
        ),
      });
      // An older server writes every draft and answers without a body.
      const kept = answer?.kept ?? [];
      for (const [key, value] of chunk) {
        if (!kept.includes(key)) {
          s.unmarked.delete(key);
          noteOwn(s, key, value, true);
        } else if (newChatText(key, value) !== "") {
          sent.delete(`d:${key}`);
          if (state === s) schedule(s, KEPT_RETRY_MS);
        }
      }
    } catch (err) {
      if (!refusedForGood(err)) throw err;
    }
  }
  settle(s, sent);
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
      await sendDrafts(s);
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

/** The cache as it stood when the account was asked (see SEVERAL WINDOWS above). */
type AskedCache = ReadonlyMap<string, string>;

function changedSince(asked: AskedCache, key: string): boolean {
  return rawGet(key) !== (asked.get(key) ?? null);
}

/** Writes the account's values into the cache, except where the cache is newer than the answer. */
function adopt(
  asked: AskedCache,
  writes: ReadonlyArray<[key: string, value: string | null]>,
): void {
  for (const [key, value] of writes) if (!changedSince(asked, key)) rawSet(key, value);
}

/**
 * Writes the account's preferences into the cache. Resolves once the account's background image
 * is in too, when the cached one was not it, so the first screen a new browser shows already has
 * the image (the caller's wait bounds this like the reads).
 */
function applyPrefs(s: SyncState, account: UiPrefs, asked: AskedCache): Promise<void> {
  const unsent = unsentEdits(s).prefs;
  const plan = planPrefs(
    account,
    { getItem: rawGet },
    {
      importing: !asked.has(PREFS_IMPORTED_KEY),
      pending: unsent,
    },
  );
  adopt(asked, plan.cache);
  if (plan.image === "drop" && !changedSince(asked, BACKGROUND_IMAGE_KEY)) {
    rawSet(BACKGROUND_IMAGE_KEY, null);
    rawSet(BACKGROUND_IMAGE_ID_KEY, null);
  }
  for (const field of plan.upload) {
    // Another window's edit: that window sends it.
    if (unsent.has(field) && !s.prefs.has(field)) continue;
    s.prefs.add(field);
    markEdit(s, `p:${field}`);
  }
  rawSet(PREFS_IMPORTED_KEY, "1");
  writeJournal(s);
  noteAccountApplied();
  return plan.image === "fetch" ? fetchImage(s, asked) : Promise.resolve();
}

/** The account's image, fetched only when the one cached here is not it. */
async function fetchImage(s: SyncState, asked: AskedCache): Promise<void> {
  try {
    const { image, imageId } = await api.getBackgroundImage();
    // Signed out meanwhile, or an image picked since, here or in another window: neither may be
    // overwritten. This window shows whichever image the cache now holds.
    if (state !== s) return;
    if (!unsentEdits(s).prefs.has(BACKGROUND_IMAGE) && !changedSince(asked, BACKGROUND_IMAGE_KEY)) {
      rawSet(BACKGROUND_IMAGE_KEY, image);
      rawSet(BACKGROUND_IMAGE_ID_KEY, image === null ? null : imageId);
    }
    noteAccountApplied();
  } catch {
    // Not this time: the cached image stays, and the next sign-in compares again.
  }
}

function applyDrafts(s: SyncState, account: Record<string, unknown>, asked: AskedCache): void {
  const unsent = unsentEdits(s).drafts;
  const plan = planDrafts(account, cachedEntries(), {
    userId: s.userId,
    importing: !asked.has(draftsImportedKey(s.userId)),
    pending: unsent,
  });
  adopt(asked, plan.cache);
  for (const [key, value] of Object.entries(account)) {
    // Words that newer ones here kept out were never read here, and may not be written over.
    const cacheKey = cacheKeyOf(key, s.userId);
    if (unsent.has(key) || cacheKey === null) continue;
    if (rawGet(cacheKey) === JSON.stringify(value)) noteOwn(s, key, value, true);
  }
  for (const key of plan.upload) {
    // Another window's edit: that window sends it.
    if (unsent.has(key) && !s.drafts.has(key)) continue;
    s.drafts.add(key);
    markEdit(s, `d:${key}`);
  }
  rawSet(draftsImportedKey(s.userId), "1");
  writeJournal(s);
  noteAccountApplied();
}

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
    drafts: new Set(journal.drafts),
    unmarked: new Set(ownMarks(userId) === null ? journal.drafts : []),
    edits: new Map(),
    draftsOpen: true,
    timer: null,
    dueAt: 0,
    sending: null,
    again: false,
    failures: 0,
  };
  signedOutEdits.clear();
  state = s;
  if (ownMarks(userId) === null) rawSet(draftMarksKey(userId), "{}");
  for (const [cacheKey, cached] of cachedEntries()) {
    const key = accountKeyOf(cacheKey, userId);
    // Pending words are not in the account yet; what is noted there is what it can hold.
    if (key !== null && !s.drafts.has(key)) noteOwn(s, key, accountValueOf(cached), true);
  }
  writeJournal(s);

  const asked = cachedEntries();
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
      return applyPrefs(s, res.prefs, asked);
    })
    .catch(failed);
  const draftsRead = api
    .getDrafts()
    .then((res) => {
      if (state === s && s.draftsOpen) applyDrafts(s, res.drafts, asked);
    })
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
  s.draftsOpen = false;
  if (signedOut) {
    if (state === s) stopAccountSync();
    return false;
  }
  if (state === s && (s.prefs.size > 0 || s.drafts.size > 0)) schedule(s, 0);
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
