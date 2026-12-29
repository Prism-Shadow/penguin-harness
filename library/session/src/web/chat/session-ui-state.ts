/**
 * What a person changed in a conversation's page, kept while the page is not there: only a few are
 * mounted at once. Opened again, it is as it was left: the message box, where the text stood, what
 * was open, the panels. In memory, by workspace scope and Session; another person's or Project's goes
 * with its scope, and its files with it.
 *
 * A Session can go on under another id ({@link moveSessionUiSnapshot}): a page that knows the old
 * one asks {@link resolveHealedSessionUiId}.
 */
import type { RecalledMessageResponse } from "@prismshadow/penguin-server/api";
import { createContext, createElement, useContext, useMemo, type Key, type ReactNode } from "react";
import {
  onSessionForgotten,
  type AttachmentTray,
  type ComposerReference,
  type MemoryChangeRow,
  type MemoryLocateTarget,
} from "@prismshadow/penguin-web/internal";
import type { ActivityDisplayMode } from "./body/activity-card";
import {
  getSessionReleaseGen,
  onSessionCacheRelease,
  releaseSessionCache,
  resetSessionReleaseGens,
} from "../lib/session-cache-release";

export { getSessionReleaseGen };

// The conversation's own files bring these three types; each goes from here with its file.
interface Edges {
  top: number;
  bottom: number;
}
interface SavedLine {
  path: readonly number[];
  top: number;
  groups: readonly number[];
}
interface ReplyRooms {
  look: string;
  rooms: (number | undefined)[];
  roots: number[];
  top: number;
}

const MAX_STORED_SESSIONS_PER_SCOPE = 40;
const MAX_STORED_SCOPES = 2;
const MAX_HEALED_IDS = 64;

export interface SessionScrollUiState {
  /** Whether auto-follow at the bottom of the transcript was active. */
  following: boolean;
  /** The block at the top of the screen while not following: pixels alone would be off once the
   * width or the type has changed. */
  anchorBlockKey: string | null;
  /** Offset (px) of the anchor block's top relative to the scroll viewport's top edge. */
  anchorOffsetPx: number;
  /** Where the transcript stood then: under another header the text keeps its place on the screen. */
  edges?: Edges;
  /**
   * The line in that block the reader was at, and whether the find bar had its groups open. The
   * offset holds only while they stand the same way.
   */
  line?: SavedLine & { found: boolean };
}

export interface SessionGroupDisclosure {
  mode: ActivityDisplayMode;
  open: boolean | null;
  disclosures: Map<Key, boolean>;
}

export interface SessionComposerUiState {
  text?: string;
  references?: ComposerReference[];
  tray?: AttachmentTray;
  goalOn?: boolean;
  goalBudgetText?: string;
  /** The caret or the selection, and how far the text was scrolled. */
  selection?: {
    start: number;
    end: number;
    direction?: "forward" | "backward" | "none";
    top?: number;
  };
}

export interface SessionPanelsUiState {
  fileOpenRequest?: { path: string } | null;
  memoryRequest?: { target: MemoryLocateTarget | null } | null;
  subagentFocus?: { sessionId: string; origin: string[] } | null;
  subagentTaskScope?: { anchorSessionId: string } | null;
}

export interface SessionUiSnapshot {
  scroll: SessionScrollUiState | null;
  groups: Map<string, SessionGroupDisclosure>;
  rows: Map<string, boolean>;
  blockHeights: Map<string, number>;
  /** By reply: what its blocks measured when the conversation was left while it was written. */
  replies: Map<string, ReplyRooms>;
  /** By Workspace-relative path: whether the file existed when last asked (named-files.ts). */
  files: Map<string, boolean>;
  /** The server's clock at the last answer that came with the messages. */
  filesAsOf?: number;
  /** The memories that were gone when last listed, with their last change (use-memory-listing.ts). */
  deletedMemories?: readonly MemoryChangeRow[];
  /** When the newest reply they answer for ended. */
  filesUntil?: number;
  composer: SessionComposerUiState;
  panels: SessionPanelsUiState;
  /** While its message box is on the page: takes `recalled` into the box. */
  takeRecalled?: () => void;
  /** A queued message taken back that no box had when it came, and the draft `text` with it. */
  recalled?: { message: RecalledMessageResponse; text: string };
}

export interface SessionUiContextValue {
  scopeKey: string;
  sessionId: string;
}

const SessionUiContext = createContext<SessionUiContextValue | null>(null);

const scopes = new Map<string, Map<string, SessionUiSnapshot>>();
/** The id a Session goes on under, by scope and its id before. */
const healedIds = new Map<string, string>();
const healKey = (scopeKey: string, sessionId: string): string => `${scopeKey}\0${sessionId}`;

/** Puts `key` last in a map that is kept in the order of use. */
function putLast<V>(map: Map<string, V>, key: string, value: V): V {
  map.delete(key);
  map.set(key, value);
  return value;
}
/** Takes out the oldest entries over `max`. */
function dropOldest<V>(map: Map<string, V>, max: number, dispose: (value: V) => void = () => {}) {
  for (const [key, value] of map) {
    if (map.size <= max) return;
    map.delete(key);
    dispose(value);
  }
}

export function resolveHealedSessionUiId(
  scopeKey: string | null,
  sessionId: string | null,
): string | null {
  if (!scopeKey || !sessionId) return sessionId;
  let id = sessionId;
  for (const seen = new Set<string>(); !seen.has(id);) {
    seen.add(id);
    id = healedIds.get(healKey(scopeKey, id)) ?? id;
  }
  return id;
}

export const isSessionUiHealed = (scopeKey: string | null, sessionId: string | null): boolean =>
  Boolean(scopeKey && sessionId && healedIds.has(healKey(scopeKey, sessionId)));

function disposeSnapshot(snapshot: SessionUiSnapshot): void {
  snapshot.composer.tray?.dispose();
  snapshot.composer.tray = undefined;
}
const disposeScope = (scope: Map<string, SessionUiSnapshot>) => scope.forEach(disposeSnapshot);

export function readSessionUiSnapshot(
  scopeKey: string | null,
  sessionId: string | null,
): SessionUiSnapshot | null {
  if (!scopeKey || !sessionId) return null;
  const scope = scopes.get(scopeKey);
  if (!scope) return null;
  putLast(scopes, scopeKey, scope);
  const snap = scope.get(sessionId);
  return snap ? putLast(scope, sessionId, snap) : null;
}

export function ensureSessionUiSnapshot(
  scopeKey: string | null,
  sessionId: string | null,
): SessionUiSnapshot | null {
  if (!scopeKey || !sessionId) return null;
  const kept = readSessionUiSnapshot(scopeKey, sessionId);
  if (kept) return kept;
  const scope = scopes.get(scopeKey) ?? putLast(scopes, scopeKey, new Map());
  dropOldest(scopes, MAX_STORED_SCOPES, disposeScope);
  const snap = putLast<SessionUiSnapshot>(scope, sessionId, {
    scroll: null,
    groups: new Map(),
    rows: new Map(),
    blockHeights: new Map(),
    replies: new Map(),
    files: new Map(),
    composer: {},
    panels: {},
  });
  dropOldest(scope, MAX_STORED_SESSIONS_PER_SCOPE, disposeSnapshot);
  return snap;
}

export function deleteSessionUiSnapshotEverywhere(sessionId: string | null): void {
  if (!sessionId) return;
  for (const scope of scopes.values()) {
    const snap = scope.get(sessionId);
    if (snap) disposeSnapshot(snap);
    scope.delete(sessionId);
  }
  for (const [key, target] of healedIds)
    if (target === sessionId || key.endsWith(`\0${sessionId}`)) healedIds.delete(key);
}

/** The Session goes on under another id, and its page with it. */
export function moveSessionUiSnapshot(
  scopeKey: string | null,
  fromSessionId: string,
  toSessionId: string,
): void {
  if (!scopeKey || !fromSessionId || !toSessionId || fromSessionId === toSessionId) return;
  putLast(healedIds, healKey(scopeKey, fromSessionId), toSessionId);
  dropOldest(healedIds, MAX_HEALED_IDS);
  const scope = scopes.get(scopeKey);
  const moved = scope?.get(fromSessionId);
  if (!scope || !moved) return;
  scope.delete(fromSessionId);
  const replaced = scope.get(toSessionId);
  if (replaced) disposeSnapshot(replaced);
  scope.set(toSessionId, moved);
}

/** The stored composer once its message has gone: empty, but for what the message left behind. */
export function clearComposerUiSnapshot(
  scopeKey: string | null,
  sessionId: string | null,
  left: { text: string; references: readonly ComposerReference[] } = { text: "", references: [] },
): void {
  const snap = readSessionUiSnapshot(scopeKey, sessionId);
  if (!snap) return;
  const { tray } = snap.composer;
  snap.composer = {
    ...(left.text !== "" ? { text: left.text } : {}),
    ...(left.references.length > 0 ? { references: [...left.references] } : {}),
    ...(tray && !tray.isEmpty ? { tray } : {}),
  };
}

export function resetAllSessionUiSnapshots(): void {
  scopes.forEach(disposeScope);
  scopes.clear();
  healedIds.clear();
  resetSessionReleaseGens();
}

onSessionCacheRelease(deleteSessionUiSnapshotEverywhere);
// A deleted conversation's files go from the server too; what an evicted one had is kept in the browser.
onSessionForgotten((sessionId) => {
  for (const scope of scopes.values()) scope.get(sessionId)?.composer.tray?.keepIn(null);
  releaseSessionCache(sessionId);
});

export function SessionUiStateProvider({
  scopeKey,
  sessionId,
  children,
}: {
  scopeKey: string | null;
  sessionId: string | null;
  children?: ReactNode;
}) {
  const value = useMemo(
    () => (scopeKey && sessionId ? { scopeKey, sessionId } : null),
    [scopeKey, sessionId],
  );
  return createElement(SessionUiContext.Provider, { value }, children);
}

export function useSessionUiContext(): SessionUiContextValue | null {
  return useContext(SessionUiContext);
}

export function readGroupDisclosure(
  ctx: SessionUiContextValue | null,
  key: string | undefined,
  mode: ActivityDisplayMode,
): SessionGroupDisclosure | null {
  if (!ctx || !key) return null;
  const saved = readSessionUiSnapshot(ctx.scopeKey, ctx.sessionId)?.groups.get(key);
  if (!saved || saved.mode !== mode) return null;
  return { ...saved, disclosures: new Map(saved.disclosures) };
}

export function writeGroupDisclosure(
  ctx: SessionUiContextValue | null,
  key: string | undefined,
  value: {
    mode: ActivityDisplayMode;
    open: boolean | null;
    disclosures: ReadonlyMap<Key, boolean>;
  },
): void {
  if (!ctx || !key) return;
  const snap = ensureSessionUiSnapshot(ctx.scopeKey, ctx.sessionId);
  if (!snap) return;
  if (value.open === null && value.disclosures.size === 0) {
    snap.groups.delete(key);
    return;
  }
  snap.groups.set(key, { ...value, disclosures: new Map(value.disclosures) });
}

export function readRowDisclosure(
  ctx: SessionUiContextValue | null,
  key: string | undefined,
): boolean | undefined {
  if (!ctx || !key) return undefined;
  return readSessionUiSnapshot(ctx.scopeKey, ctx.sessionId)?.rows.get(key);
}

export function writeRowDisclosure(
  ctx: SessionUiContextValue | null,
  key: string | undefined,
  open: boolean,
): void {
  if (ctx && key) ensureSessionUiSnapshot(ctx.scopeKey, ctx.sessionId)?.rows.set(key, open);
}
