import { createStore } from "zustand/vanilla";
import { useStore } from "zustand/react";

/**
 * Per-Session "the user has seen the latest reply" markers — the read/unread half of the
 * sidebar's completion glyph.
 *
 * The server has no notion of a read receipt: there is no notifications table, no read/seen
 * column on `sessions`, and `SessionInfo` carries no such field, so a server-side marker would
 * need schema + API changes. This follows the precedent pinned-sessions.ts already set for a
 * per-Session flag the API does not model: persist it per Project in localStorage under the
 * `penguin.…` key naming, with injectable storage (vitest runs in Node, no localStorage).
 *
 * Consequences, deliberately accepted:
 * - per BROWSER, not per user — the same account on another device starts with its own markers;
 * - no cross-tab sync — the repo has no `storage` listener anywhere and says so on purpose
 *   (chat-defaults-event.ts: "Same-tab only by design"), so a second tab keeps its own view
 *   until it reloads.
 *
 * "Read" is a timestamp comparison rather than a flag, because the question is not "was this
 * Session ever opened" but "was it opened SINCE its last reply": the marker holds when the user
 * last looked, and `SessionInfo.lastActiveAt` (stamped by the server at run start and again at
 * run end) holds when the Session last did anything. Later activity than the marker = unread.
 */

/** Minimal storage interface (the subset of localStorage used here); tests inject an in-memory implementation. */
export interface SessionSeenStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Storage key of one Project's seen markers (sidebar key-naming convention, `penguin.pinnedSessions.<projectId>` &c.). */
export const sessionSeenKey = (projectId: string): string => `penguin.sessionSeen.${projectId}`;

/**
 * Cap on remembered markers per Project. Only Sessions the user actually opened get one, so
 * this is generous; past it the least recently seen are dropped, and a dropped Session falls
 * back to `seededAt` — i.e. reads as read, not as a surprise unread.
 */
const MAX_MARKERS = 500;

/** One Project's markers: when the user last looked at each Session, plus the baseline below. */
export interface SessionSeenState {
  /**
   * Epoch ms this browser first showed the Project. Everything that last ran at or before it counts
   * as read without its own marker — otherwise every historical conversation would light up at
   * once, which is noise, not information. 0 only for a stored blob without one: see `read`.
   */
  seededAt: number;
  /** sessionId → epoch ms the user last had it open. */
  seen: ReadonlyMap<string, number>;
}

const EMPTY: SessionSeenState = { seededAt: 0, seen: new Map() };

function storageOf(injected?: SessionSeenStorage): SessionSeenStorage | null {
  if (injected) return injected;
  try {
    // localStorage is resolved INSIDE the try, never as a default parameter: merely touching it
    // throws a SecurityError when site data is blocked (or in a partitioned iframe).
    return localStorage;
  } catch {
    return null; // No storage at all (privacy mode edge): each visit is a first look.
  }
}

/** Parses one Project's stored blob; anything malformed degrades to "nothing remembered". */
export function parseSessionSeen(raw: string | null): SessionSeenState {
  if (raw === null) return EMPTY;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return EMPTY;
    const o = parsed as { seededAt?: unknown; seen?: unknown };
    const seededAt = typeof o.seededAt === "number" && Number.isFinite(o.seededAt) ? o.seededAt : 0;
    const seen = new Map<string, number>();
    if (typeof o.seen === "object" && o.seen !== null) {
      for (const [id, at] of Object.entries(o.seen as Record<string, unknown>)) {
        if (typeof at === "number" && Number.isFinite(at)) seen.set(id, at);
      }
    }
    return { seededAt, seen };
  } catch {
    return EMPTY;
  }
}

/** Serializes one Project's markers, keeping only the `MAX_MARKERS` most recently seen. */
export function serializeSessionSeen(state: SessionSeenState): string {
  let entries = [...state.seen];
  if (entries.length > MAX_MARKERS) {
    entries.sort((a, b) => b[1] - a[1]);
    entries = entries.slice(0, MAX_MARKERS);
  }
  return JSON.stringify({ seededAt: state.seededAt, seen: Object.fromEntries(entries) });
}

/**
 * Records that the user is looking at a Session now.
 *
 * The marker is the LATER of the wall clock and the Session's own `lastActiveAt`, so opening a
 * Session always marks it read even when this browser's clock lags the server's — a stuck unread
 * badge is the failure users actually notice.
 */
export function markSessionSeen(
  state: SessionSeenState,
  sessionId: string,
  lastActiveAt: string,
  now: number = Date.now(),
): SessionSeenState {
  const activeAt = Date.parse(lastActiveAt);
  const at = Number.isNaN(activeAt) ? now : Math.max(now, activeAt);
  if (state.seen.get(sessionId) === at) return state; // No-op: skip the write and the re-render.
  return { seededAt: state.seededAt, seen: new Map(state.seen).set(sessionId, at) };
}

/** Prune on Session delete; returns the input state unchanged when nothing was remembered. */
export function forgetSessionSeen(state: SessionSeenState, sessionId: string): SessionSeenState {
  if (!state.seen.has(sessionId)) return state;
  const seen = new Map(state.seen);
  seen.delete(sessionId);
  return { seededAt: state.seededAt, seen };
}

/**
 * Whether a Session has run since the user last looked at it.
 *
 * Unknown Sessions fall back to `seededAt`, so only activity after this browser first saw the
 * Project counts as unread. An unparseable timestamp reads as read (never invent an alert).
 */
export function isSessionUnread(state: SessionSeenState, sessionId: string, lastActiveAt: string) {
  const activeAt = Date.parse(lastActiveAt);
  if (Number.isNaN(activeAt)) return false;
  return activeAt > (state.seen.get(sessionId) ?? state.seededAt);
}

// —— Module-level store: storage key → markers, every subscriber re-renders on change ——

// The Map doubles as the lazy parse cache: read() fills in a missing key IN PLACE (no new
// reference, no notification — it runs inside a render via useSessionSeen's selector), while
// write() swaps in a new Map so subscribers are notified. Same shape as draft-sessions.ts.
const seenStore = createStore<{ cache: Map<string, SessionSeenState> }>(() => ({
  cache: new Map(),
}));

function read(key: string, storage?: SessionSeenStorage): SessionSeenState {
  const { cache } = seenStore.getState();
  const hit = cache.get(key);
  if (hit) return hit;
  const s = storageOf(storage);
  let state = EMPTY;
  if (s) {
    try {
      state = parseSessionSeen(s.getItem(key));
    } catch {
      state = EMPTY;
    }
  }
  // The first look: from now on, a reply is new.
  if (state.seededAt === 0) state = { seededAt: Date.now(), seen: state.seen };
  cache.set(key, state);
  return state;
}

/** Applies one change to the stored copy alone, which gets `seededAt` if it has none. */
function store(
  key: string,
  change: (state: SessionSeenState) => SessionSeenState,
  seededAt: number,
  storage?: SessionSeenStorage,
): void {
  const s = storageOf(storage);
  if (!s) return;
  try {
    const raw = s.getItem(key);
    const stored = parseSessionSeen(raw);
    const next = serializeSessionSeen(
      change({ seededAt: stored.seededAt || seededAt, seen: stored.seen }),
    );
    if (next !== raw) s.setItem(key, next);
  } catch {
    // Quota / private mode: the in-memory copy still serves this tab.
  }
}

/**
 * Applies one change to this window's copy and to the stored one, where other windows write too.
 * `quiet`: no mark on screen changes with it, so nothing is drawn for it; the next read has it.
 */
function write(
  key: string,
  change: (state: SessionSeenState) => SessionSeenState,
  storage?: SessionSeenStorage,
  quiet = false,
): void {
  const current = read(key, storage);
  const next = change(current);
  if (next === current) return;
  store(key, change, current.seededAt, storage);
  if (quiet) seenStore.getState().cache.set(key, next);
  else seenStore.setState((prev) => ({ cache: new Map(prev.cache).set(key, next) }));
}

/** One Project's markers now. */
export function sessionSeenOf(projectId: string, storage?: SessionSeenStorage): SessionSeenState {
  return read(sessionSeenKey(projectId), storage);
}

/** Reactive read of one Project's markers (the EMPTY constant when no Project is selected). */
export function useSessionSeen(projectId: string | null): SessionSeenState {
  return useStore(seenStore, () => (projectId ? sessionSeenOf(projectId) : EMPTY));
}

/**
 * Remembers when this browser first showed a Project, called before its list is asked for: what
 * ran until then is read, and a reply from then on is unread, however long its row takes to come.
 */
export function noteProjectSeen(projectId: string | null, storage?: SessionSeenStorage): void {
  if (projectId === null) return;
  const { seededAt } = sessionSeenOf(projectId, storage);
  store(sessionSeenKey(projectId), (state) => state, seededAt, storage);
}

/** Marks a Session read. */
export function noteSessionSeen(
  projectId: string | null,
  sessionId: string,
  lastActiveAt: string,
  storage?: SessionSeenStorage,
): void {
  if (projectId === null) return;
  // Already read as far as it goes: the later time only counts where the oldest markers are dropped.
  const quiet = !isSessionUnread(sessionSeenOf(projectId, storage), sessionId, lastActiveAt);
  mark(projectId, sessionId, lastActiveAt, storage, quiet);
}

function mark(
  projectId: string,
  sessionId: string,
  lastActiveAt: string,
  storage: SessionSeenStorage | undefined,
  quiet: boolean,
): void {
  const now = Date.now();
  write(
    sessionSeenKey(projectId),
    (state) => markSessionSeen(state, sessionId, lastActiveAt, now),
    storage,
    quiet,
  );
}

/** The conversations on screen in this window: session id → its Project, one entry per page. */
const onScreen = new Map<string, string[]>();

/**
 * Tells that a conversation is on screen, until the returned function is called. A run of it that
 * ends meanwhile is read as it ends (`noteRunEnded`).
 */
export function watchSession(projectId: string, sessionId: string): () => void {
  onScreen.set(sessionId, [...(onScreen.get(sessionId) ?? []), projectId]);
  return () => {
    const left = [...(onScreen.get(sessionId) ?? [])];
    left.splice(left.indexOf(projectId), 1);
    if (left.length > 0) onScreen.set(sessionId, left);
    else onScreen.delete(sessionId);
  };
}

/**
 * A run ended, and the caller is about to change its row: of a conversation on screen the reply
 * is read then and there. Nothing is drawn for the marker itself. The draw for the row reads it,
 * so the row never stands there with its new state and the old marker.
 */
export function noteRunEnded(
  sessionId: string,
  lastActiveAt: string,
  storage?: SessionSeenStorage,
): void {
  for (const projectId of new Set(onScreen.get(sessionId)))
    mark(projectId, sessionId, lastActiveAt, storage, true);
}

/** Drops a deleted Session's marker so the id cannot linger in storage forever. */
export function forgetSession(
  projectId: string | null,
  sessionId: string,
  storage?: SessionSeenStorage,
): void {
  if (projectId === null) return;
  write(sessionSeenKey(projectId), (state) => forgetSessionSeen(state, sessionId), storage);
}

/** Test seam: drops the in-memory parse cache so a fresh storage stub is re-read. */
export function resetSessionSeenCache(): void {
  seenStore.setState({ cache: new Map() });
}
