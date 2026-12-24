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
 * on the network — and carried to the account a moment later, batched. Of two preferences the
 * last write wins.
 *
 * NOBODY'S WORDS ARE OVERWRITTEN. A draft's save names the state it began at (`DraftStart`). When
 * the account holds another one by then, because the person wrote on another device too, it leaves
 * that as it is and answers with it; the words of both are joined here (join-drafts.ts), the open
 * box takes them in (watchDraft), and the result goes up. The account tells the person's pages
 * which drafts have changed (`drafts_changed`): one that shows such a draft reads it once the
 * other side pauses, so that all of them end with the same text and nothing more is sent.
 *
 * AN EDIT THE ACCOUNT HAS NOT ACKNOWLEDGED IS PENDING, and pending survives a reload: its name is
 * journaled in the cache (`penguin.syncPending.<user>`), so the next sign-in keeps the cached
 * value instead of overwriting it with the account's older one, and sends it again. That is what
 * makes "the account wins" safe offline, across a crash, and for a draft too large for the
 * account (which stays pending, and so stays in the one browser it was typed in).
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
import type { ServerEvent, UiPrefs } from "@prismshadow/penguin-server/api";
import {
  DRAFTS_PATCH_MAX_ENTRIES,
  DRAFT_VALUE_MAX_CHARS,
  draftMark,
} from "@prismshadow/penguin-server/api";
import * as api from "../../api/endpoints";
import { ApiError } from "../../api/client";
import { subscribeUserEvents } from "../amsp/user-events";
import {
  emptiedOf,
  emptyCached,
  noteAccountApplied,
  storedVersions,
  subscribeCachedWrites,
} from "./cache";
import { readThemePacks } from "./theme-packs";
import {
  accountKeyOf,
  accountValueOf,
  cacheKeyOf,
  joinWithAccount,
  knownTo,
  planDrafts,
  withTry,
  type DraftStart,
} from "./drafts";
import { isSending, kindOf } from "./join-drafts";
import type { Versions } from "./versions";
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
/** How long the other side pauses before what it wrote is read into an open box. */
export const DRAFT_READ_MS = 1000;
/** How long a draft is left alone while a message is on its way out of it on another device. */
const SENDING_WAIT_MS = 60_000;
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
  /** Names with an unacknowledged edit: preference fields, and the account's draft keys. */
  prefs: Set<PendingPref>;
  drafts: Set<string>;
  /** Edits per name, so a send only clears what it carried (an edit during the send stays pending). */
  edits: Map<string, number>;
  /** The mark of what the account holds of a draft, as this page last read or wrote it. */
  marks: Map<string, string>;
  /** Saves put off while a message is on its way out of the draft: since when, and until when. */
  putOff: Map<string, { since: number; until: number }>;
  /** Where this page's edit of a draft began, should another window have cleared that away. */
  begun: Map<string, string | null>;
  /** Drafts that were changed elsewhere and not read here since: the mark of the last change. */
  behind: Map<string, string | null>;
  readTimer: ReturnType<typeof setTimeout> | null;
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

const isText = (value: unknown): boolean => value === null || typeof value === "string";

interface Journal {
  prefs: PendingPref[];
  drafts: string[];
  /** Where the edits of a draft began; missing for one from before this was written down. */
  starts: Record<string, DraftStart>;
}

function readJournal(userId: string): Journal {
  try {
    const parsed = JSON.parse(rawGet(syncPendingKey(userId)) ?? "null") as unknown;
    if (typeof parsed !== "object" || parsed === null) return { prefs: [], drafts: [], starts: {} };
    const { prefs, drafts, starts } = parsed as Record<string, unknown>;
    const strings = (v: unknown): string[] =>
      Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    const known = new Set<string>([BACKGROUND_IMAGE, ...SYNCED_PREFS.map((p) => p.field)]);
    return {
      prefs: strings(prefs).filter((p): p is PendingPref => known.has(p)),
      drafts: strings(drafts),
      starts: Object.fromEntries(
        Object.entries((starts ?? {}) as Record<string, DraftStart | null>).filter(
          (entry): entry is [string, DraftStart] =>
            entry[1] !== null && isText(entry[1].was) && [entry[1].tried].flat().every(isText),
        ),
      ),
    };
  } catch {
    return { prefs: [], drafts: [], starts: {} };
  }
}

/**
 * Writes this page's unacknowledged edits down. The drafts' part is shared by all windows of the
 * browser, as the cached drafts are: what another one has written down stays, and `change` alters
 * the entries of the drafts it names.
 */
function writeJournal(s: SyncState, change?: (journal: Journal) => void): void {
  const journal = readJournal(s.userId);
  journal.prefs = [...s.prefs];
  journal.drafts = [...new Set([...journal.drafts, ...s.drafts])];
  change?.(journal);
  const { prefs, drafts, starts } = journal;
  const none = prefs.length === 0 && drafts.length === 0;
  const begun = Object.keys(starts).length > 0 ? { starts } : {};
  const text = none ? null : JSON.stringify({ prefs, drafts, ...begun });
  rawSet(syncPendingKey(s.userId), text);
  // No room for where they began: what is pending at least, whose last save wins then.
  if (rawGet(syncPendingKey(s.userId)) !== text)
    rawSet(syncPendingKey(s.userId), JSON.stringify({ prefs, drafts }));
}

/** A cached draft's text as the account holds it; null for none, and for one that is no JSON. */
function jsonOf(cached: string | null): string | null {
  const value = cached === null ? null : accountValueOf(cached);
  return value == null ? null : JSON.stringify(value);
}

/**
 * The account holds `json` of the draft `key` now, and the cache `cached`. What was typed here
 * since began at that.
 */
function accountHolds(s: SyncState, key: string, json: string | null, cached: string | null): void {
  const mark = draftMark(json);
  s.marks.set(key, mark);
  s.putOff.delete(key);
  // Another change can have been told of before the answer to a save was here.
  if (s.behind.get(key) === mark) s.behind.delete(key);
  else if (behindOnScreen(s).includes(key)) readSoon(s, DRAFT_READ_MS);
  if (s.drafts.has(key)) s.begun.set(key, json);
  const current = cached === json;
  writeJournal(s, (journal) => {
    if (!current && journal.drafts.includes(key)) journal.starts[key] = { was: json, tried: [] };
    else {
      journal.drafts = journal.drafts.filter((name) => name !== key);
      delete journal.starts[key];
    }
  });
}

// ---------------------------------------------------------------------------- edits

function markEdit(s: SyncState, name: string): void {
  s.edits.set(name, (s.edits.get(name) ?? 0) + 1);
}

/** A user edit of a cached key: track it and schedule the send. */
function onCachedWrite(key: string, before: string | null): void {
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
  const begun = state.drafts.has(draftKey);
  state.drafts.add(draftKey);
  markEdit(state, `d:${draftKey}`);
  // Until now the cache held what the account does: that is where this edit begins.
  if (!begun) {
    state.begun.set(draftKey, jsonOf(before));
    writeJournal(state, ({ starts }) => (starts[draftKey] ??= { was: jsonOf(before), tried: [] }));
  }
  state.putOff.delete(draftKey);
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
  for (const [name, edits] of sent) {
    if ((s.edits.get(name) ?? 0) !== edits) continue;
    if (name.startsWith("p:")) s.prefs.delete(name.slice(2) as PendingPref);
    else s.drafts.delete(name.slice(2));
  }
  writeJournal(s, (journal) => {
    // One that begins anew has words of another window, or typed during the send.
    const isOver = (key: string) => sent.has(`d:${key}`) && !s.drafts.has(key);
    const open = (key: string) => !isOver(key) || journal.starts[key]?.tried.length === 0;
    journal.drafts = journal.drafts.filter(open);
    journal.starts = Object.fromEntries(
      Object.entries(journal.starts).filter(([key]) => journal.drafts.includes(key)),
    );
  });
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
  const now = Date.now();
  for (const key of s.drafts) {
    const wait = s.putOff.get(key);
    if (wait !== undefined && wait.until > now) {
      schedule(s, wait.until - now);
      continue;
    }
    const cacheKey = cacheKeyOf(key, s.userId);
    const cached = cacheKey === null ? null : rawGet(cacheKey);
    // Too large for the account: it stays pending, and so stays in this browser.
    if (cached !== null && cached.length > DRAFT_VALUE_MAX_CHARS) continue;
    const value = cached === null ? null : accountValueOf(cached);
    sent.set(`d:${key}`, s.edits.get(`d:${key}`) ?? 0);
    // Not JSON: nothing any browser could restore. Forgotten rather than sent.
    if (value === undefined) continue;
    writes.push([key, value]);
  }
  for (let at = 0; at < writes.length; at += DRAFTS_PATCH_MAX_ENTRIES) {
    const chunk = writes.slice(at, at + DRAFTS_PATCH_MAX_ENTRIES);
    const texts = chunk.map(([key, value]) => [key, value === null ? null : JSON.stringify(value)]);
    const known: Record<string, string[]> = {};
    /** Tries whose answer can't have been lost: this is the first. */
    const first = new Set<string>();
    // Written down before it goes: the save can get through and its answer not.
    writeJournal(s, ({ starts }) => {
      for (const [key, json] of texts as Array<[string, string | null]>) {
        const begun = s.begun.get(key);
        const start = starts[key] ?? (begun === undefined ? begun : { was: begun, tried: [] });
        if (start === undefined) continue;
        if (!start.tried.includes(json)) first.add(key);
        known[key] = knownTo(start);
        starts[key] = withTry(start, json);
      }
    });
    let held: Record<string, unknown> = {};
    let refused = false;
    try {
      held = (await api.patchDrafts({ drafts: Object.fromEntries(chunk), known }))?.held ?? {};
    } catch (err) {
      if (!refusedForGood(err)) throw err;
      refused = true;
    }
    // Signed out meanwhile: the journal has it.
    if (state !== s) return;
    for (const [key, json] of texts as Array<[string, string | null]>) {
      if (Object.hasOwn(held, key)) {
        sent.delete(`d:${key}`);
        writeJournal(s, ({ starts }) => {
          const start = starts[key];
          if (start && first.has(key)) start.tried = start.tried.filter((text) => text !== json);
        });
        takeIn(s, key, held[key] == null ? null : JSON.stringify(held[key]));
      } else if (!refused) {
        accountHolds(s, key, json, jsonOf(rawGet(cacheKeyOf(key, s.userId) ?? "")));
      }
    }
  }
  settle(s, sent);
}

/** The account's draft `key` was changed elsewhere, to `theirs`: its words join the ones here. */
function takeIn(s: SyncState, key: string, theirs: string | null): void {
  const cacheKey = cacheKeyOf(key, s.userId);
  if (cacheKey === null) return;
  const now = Date.now();
  const since = s.putOff.get(key)?.since ?? now;
  const mine = jsonOf(rawGet(cacheKey));
  const start = readJournal(s.userId).starts[key] ?? { was: null, tried: [] };
  const joined = joinWithAccount(key, start, theirs, mine, now - since >= SENDING_WAIT_MS);
  if (joined === undefined) {
    // The device that sends says so when it is done; asking again is for one that is gone.
    const wait = now - since < SENDING_WAIT_MS ? RETRY_MS[0] : RETRY_MS[1];
    s.putOff.set(key, { since, until: now + wait });
    schedule(s, wait);
    return;
  }
  const before = rawGet(cacheKey);
  if (joined === theirs) s.drafts.delete(key);
  else {
    s.drafts.add(key);
    schedule(s, 0);
  }
  // Written down before the words are there: another window can answer them at once.
  accountHolds(s, key, theirs, joined);
  setDraft(cacheKey, joined);
  tellWatchers(key, cacheKey, {
    from: "account",
    before,
    gone: joined === null && (storedVersions(before) ?? true),
  });
}

/** Writes what the account holds of a draft into the cache; null empties it. */
function setDraft(cacheKey: string, json: string | null): void {
  if (json !== null) return rawSet(cacheKey, json);
  try {
    if (localStorage.getItem(cacheKey) !== null) emptyCached(cacheKey);
  } catch {
    // Blocked site data: nothing is cached.
  }
}

// ------------------------------------------------------------------ changed elsewhere

/** A cached draft was changed by another device or another window. */
export interface DraftChange {
  from: "account" | "window";
  /** What the cache held until then. */
  before: string | null;
  /** Its words were sent or deleted, and nothing of it is left: the versions that went, if known. */
  gone: Versions | boolean;
}

const watchers = new Map<string, Set<(change: DraftChange) => void>>();

function tellWatchers(key: string, cacheKey: string, change: DraftChange): void {
  // The list of parked drafts has a copy in memory.
  if (kindOf(key) === "parked") noteAccountApplied();
  for (const listener of [...(watchers.get(cacheKey) ?? [])]) listener(change);
}

/**
 * Hears that another device or another window of this browser changed the cached draft `cacheKey`,
 * which its box is about to show. Returns the unsubscribe.
 */
export function watchDraft(cacheKey: string, listener: (change: DraftChange) => void): () => void {
  const listeners = watchers.get(cacheKey) ?? new Set();
  watchers.set(cacheKey, listeners);
  listeners.add(listener);
  const key = state === null ? null : accountKeyOf(cacheKey, state.userId);
  if (state !== null && key !== null && state.behind.has(key)) readSoon(state, 0);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) watchers.delete(cacheKey);
  };
}

/** The drafts on screen that were changed elsewhere since they were read. */
const behindOnScreen = (s: SyncState): string[] =>
  [...s.behind.keys()].filter((key) => watchers.has(cacheKeyOf(key, s.userId) ?? ""));

function readSoon(s: SyncState, delayMs: number): void {
  if (s.readTimer !== null) clearTimeout(s.readTimer);
  s.readTimer = setTimeout(() => {
    s.readTimer = null;
    void readBehind(s);
  }, delayMs);
}

async function readBehind(s: SyncState): Promise<void> {
  let isWaiting = false;
  for (const key of behindOnScreen(s)) {
    const cacheKey = cacheKeyOf(key, s.userId);
    if (cacheKey === null) continue;
    const mark = s.behind.get(key) ?? null;
    s.behind.delete(key);
    /** Changes with each edit and save of this page and of the browser's other windows. */
    const stand = () =>
      JSON.stringify([
        rawGet(cacheKey),
        s.marks.get(key),
        readJournal(s.userId).starts[key],
        // A draft that was written and emptied since reads as it did before.
        s.edits.get(`d:${key}`),
      ]);
    const asked = stand();
    const answer = await api.getDrafts(key).catch(() => null);
    if (state !== s) return;
    // A draft of one's own to save meanwhile: the account answers that with what it holds.
    if (s.drafts.has(key)) continue;
    if (answer === null || stand() !== asked) {
      if (!s.behind.has(key)) s.behind.set(key, mark);
      // The answer can be older than what is here by now.
      if (answer !== null) readSoon(s, DRAFT_READ_MS);
      continue;
    }
    const value = answer.drafts[key];
    // Neither there nor emptied: dropped with its conversation, or to make room.
    if (value === undefined && answer.emptied?.includes(key) !== true) continue;
    // A message is on its way out of it; once that is over, the draft changes again. Its device
    // may be gone: then it is taken in with its mark, as a save does (joinWithAccount).
    if (isSending(value)) {
      const now = Date.now();
      const since = s.putOff.get(key)?.since ?? now;
      if (now - since < SENDING_WAIT_MS) {
        s.putOff.set(key, { since, until: now });
        if (!s.behind.has(key)) s.behind.set(key, mark);
        isWaiting = true;
        continue;
      }
    }
    s.putOff.delete(key);
    const json = value === undefined ? null : JSON.stringify(value);
    const { drafts, starts } = readJournal(s.userId);
    if (drafts.includes(key)) {
      // Another window of this browser has an edit of it to save.
      const start = starts[key];
      if (start !== undefined && !knownTo(start).includes(draftMark(json))) takeIn(s, key, json);
      continue;
    }
    const before = rawGet(cacheKey);
    s.marks.set(key, draftMark(json));
    if (before === json) continue;
    setDraft(cacheKey, json);
    tellWatchers(key, cacheKey, {
      from: "account",
      before,
      gone: json === null && (storedVersions(before) ?? true),
    });
  }
  if (isWaiting && s.readTimer === null) readSoon(s, RETRY_MS[0]);
}

function onUserEvent(event: ServerEvent): void {
  const s = state;
  if (s === null) return;
  if (event.type === "resync_required") {
    for (const cacheKey of watchers.keys()) {
      const key = accountKeyOf(cacheKey, s.userId);
      if (key !== null) s.behind.set(key, null);
    }
  } else if (event.type === "drafts_changed") {
    const { starts } = readJournal(s.userId);
    for (const [key, mark] of Object.entries(event.drafts)) {
      const start = starts[key];
      // This page's own save, or another window's of this browser.
      if (s.marks.get(key) === mark || (start && knownTo(start).includes(mark))) continue;
      const cacheKey = cacheKeyOf(key, s.userId);
      if (cacheKey === null) continue;
      if (s.drafts.has(key)) {
        if (s.putOff.delete(key)) schedule(s, 0);
        s.behind.set(key, mark);
      } else if (draftMark(jsonOf(rawGet(cacheKey))) === mark) s.marks.set(key, mark);
      else s.behind.set(key, mark);
    }
  } else return;
  if (behindOnScreen(s).length > 0) readSoon(s, DRAFT_READ_MS);
}

subscribeUserEvents(onUserEvent);

/** Another window of this browser wrote the cached draft a box here shows. */
function onOtherWindow({ key: cacheKey, oldValue, newValue }: StorageEvent): void {
  if (state === null || cacheKey === null || !watchers.has(cacheKey)) return;
  const key = accountKeyOf(cacheKey, state.userId);
  if (key === null || newValue === null) return;
  const gone = emptiedOf(newValue);
  tellWatchers(key, cacheKey, { from: "window", before: oldValue, gone });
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

function applyDrafts(
  s: SyncState,
  { drafts: account, emptied = [] }: { drafts: Record<string, unknown>; emptied?: string[] },
): void {
  const plan = planDrafts(account, cachedEntries(), {
    userId: s.userId,
    importing: rawGet(draftsImportedKey(s.userId)) === null,
    pending: s.drafts,
    starts: readJournal(s.userId).starts,
    emptied,
  });
  const gone = new Set(emptied.map((key) => cacheKeyOf(key, s.userId)));
  for (const [key, held] of plan.joined) {
    s.marks.set(key, draftMark(held));
    writeJournal(s, ({ starts }) => (starts[key] = { was: held, tried: [] }));
  }
  for (const [key, value] of plan.cache) {
    if (value === null && gone.has(key)) setDraft(key, null);
    else rawSet(key, value);
  }
  for (const key of plan.upload) {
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
    prefs: new Set([...journal.prefs, ...signedOutEdits]),
    drafts: new Set(journal.drafts),
    edits: new Map(),
    marks: new Map(),
    putOff: new Map(),
    begun: new Map(),
    behind: new Map(),
    readTimer: null,
    draftsOpen: true,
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
    .then((res) => (state === s ? applyPrefs(s, res.prefs) : undefined))
    .catch(failed);
  const draftsRead = api
    .getDrafts()
    .then((res) => {
      if (state === s && s.draftsOpen) applyDrafts(s, res);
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
  if (state !== null && state.readTimer !== null) clearTimeout(state.readTimer);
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
  window.addEventListener("storage", onOtherWindow);
}
