/**
 * In-memory per-session UI state store for lossless session unmount.
 *
 * PageArea caps the number of mounted `<Activity>` session subtrees to keep V8 heap and DOM size
 * bounded. Everything a user adjusted inside a conversation — composer draft (live text, staged
 * references, AttachmentTray uploads, goal toggle & budget, caret), message-anchored scroll
 * position and follow state, expanded/collapsed work groups, step rows and file/memory cards,
 * cached block heights, which of the files the replies name exist, and open panel focus commands —
 * is preserved here per `(workspaceScope, sessionId)` so reopening an evicted session rebuilds it
 * identically.
 *
 * Scoped to `PageWorkspace`'s `(accountScope, scope)` lifetime: switching projects or accounts
 * drops prior scopes (disposing any stashed AttachmentTrays cleanly), and standalone tests that
 * mount components outside a provider receive `null` scope and never leak state across tests.
 */
import type { RecalledMessageResponse } from "@prismshadow/penguin-server/api";
import type { SavedLine } from "./reading-line";
import type { ReplyRooms } from "./reply-parts";
import type { Edges } from "./stream-follow";
import { createContext, createElement, useContext, useMemo, type Key, type ReactNode } from "react";
import type {
  AttachmentTray,
  ComposerReference,
  MemoryChangeRow,
  MemoryLocateTarget,
} from "@prismshadow/penguin-web/internal";
import type { ActivityDisplayMode } from "./body/activity-card";
import {
  getSessionReleaseGen,
  onSessionCacheRelease,
  resetSessionReleaseGens,
} from "../lib/session-cache-release";

export { getSessionReleaseGen };

const MAX_STORED_SESSIONS_PER_SCOPE = 40;
const MAX_STORED_SCOPES = 2;
const MAX_HEALED_IDS = 64;

export interface SessionScrollUiState {
  /** Whether auto-follow at the bottom of the transcript was active. */
  following: boolean;
  /**
   * Top-level transcript block key (`anchor-<id>`, `turn-<id>`, `steer-<id>`) anchored at the top
   * of the viewport when `following === false`. Anchoring by message block rather than raw pixels
   * survives viewport resizes, font/theme changes, and virtualized spacer estimation.
   */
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
/** Maps `${scopeKey}\0${oldId}` → healed `newId` so unmounting/cleanup closures never orphan old entries. */
const healedIds = new Map<string, string>();

function healKey(scopeKey: string, sessionId: string): string {
  return `${scopeKey}\0${sessionId}`;
}

export function resolveHealedSessionUiId(
  scopeKey: string | null,
  sessionId: string | null,
): string | null {
  if (!scopeKey || !sessionId) return sessionId;
  let cur = sessionId;
  const visited = new Set<string>();
  while (!visited.has(cur)) {
    visited.add(cur);
    const next = healedIds.get(healKey(scopeKey, cur));
    if (!next) break;
    cur = next;
  }
  return cur;
}

export function isSessionUiHealed(scopeKey: string | null, sessionId: string | null): boolean {
  if (!scopeKey || !sessionId) return false;
  return healedIds.has(healKey(scopeKey, sessionId));
}

function disposeSnapshot(snapshot: SessionUiSnapshot): void {
  snapshot.composer.tray?.dispose();
  snapshot.composer.tray = undefined;
}

function getScopeMap(scopeKey: string, create: boolean): Map<string, SessionUiSnapshot> | null {
  const hit = scopes.get(scopeKey);
  if (hit) {
    // Touch LRU order
    scopes.delete(scopeKey);
    scopes.set(scopeKey, hit);
    return hit;
  }
  if (!create) return null;
  const created = new Map<string, SessionUiSnapshot>();
  scopes.set(scopeKey, created);
  while (scopes.size > MAX_STORED_SCOPES) {
    const oldestKey = scopes.keys().next().value;
    if (oldestKey === undefined) break;
    const evictedScope = scopes.get(oldestKey);
    scopes.delete(oldestKey);
    if (evictedScope) {
      for (const snap of evictedScope.values()) disposeSnapshot(snap);
    }
  }
  return created;
}

function createEmptySnapshot(): SessionUiSnapshot {
  return {
    scroll: null,
    groups: new Map(),
    rows: new Map(),
    blockHeights: new Map(),
    replies: new Map(),
    files: new Map(),
    composer: {},
    panels: {},
  };
}

export function readSessionUiSnapshot(
  scopeKey: string | null,
  sessionId: string | null,
): SessionUiSnapshot | null {
  if (!scopeKey || !sessionId) return null;
  const map = getScopeMap(scopeKey, false);
  if (!map) return null;
  const snap = map.get(sessionId) ?? null;
  if (snap) {
    map.delete(sessionId);
    map.set(sessionId, snap);
  }
  return snap;
}

export function ensureSessionUiSnapshot(
  scopeKey: string | null,
  sessionId: string | null,
): SessionUiSnapshot | null {
  if (!scopeKey || !sessionId) return null;
  const map = getScopeMap(scopeKey, true)!;
  let snap = map.get(sessionId);
  if (snap) {
    map.delete(sessionId);
    map.set(sessionId, snap);
    return snap;
  }
  snap = createEmptySnapshot();
  map.set(sessionId, snap);
  while (map.size > MAX_STORED_SESSIONS_PER_SCOPE) {
    const oldestId = map.keys().next().value;
    if (oldestId === undefined) break;
    const evicted = map.get(oldestId);
    map.delete(oldestId);
    if (evicted) disposeSnapshot(evicted);
  }
  return snap;
}

export function deleteSessionUiSnapshot(scopeKey: string | null, sessionId: string | null): void {
  if (!scopeKey || !sessionId) return;
  const map = scopes.get(scopeKey);
  if (!map) return;
  const existing = map.get(sessionId);
  if (existing) {
    disposeSnapshot(existing);
    map.delete(sessionId);
  }
}

export function deleteSessionUiSnapshotEverywhere(sessionId: string | null): void {
  if (!sessionId) return;
  for (const map of scopes.values()) {
    const existing = map.get(sessionId);
    if (existing) {
      disposeSnapshot(existing);
      map.delete(sessionId);
    }
  }
  const suffix = `\0${sessionId}`;
  for (const [hk, target] of [...healedIds]) {
    if (target === sessionId || hk.endsWith(suffix)) {
      healedIds.delete(hk);
    }
  }
}

export function moveSessionUiSnapshot(
  scopeKey: string | null,
  fromSessionId: string,
  toSessionId: string,
): void {
  if (!scopeKey || !fromSessionId || !toSessionId || fromSessionId === toSessionId) return;
  const hk = healKey(scopeKey, fromSessionId);
  healedIds.delete(hk);
  healedIds.set(hk, toSessionId);
  while (healedIds.size > MAX_HEALED_IDS) {
    const oldest = healedIds.keys().next().value;
    if (oldest === undefined) break;
    healedIds.delete(oldest);
  }
  const map = scopes.get(scopeKey);
  if (!map) return;
  const existing = map.get(fromSessionId);
  if (!existing) return;
  map.delete(fromSessionId);
  const replaced = map.get(toSessionId);
  if (replaced && replaced !== existing) disposeSnapshot(replaced);
  map.set(toSessionId, existing);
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
  for (const map of scopes.values()) {
    for (const snap of map.values()) disposeSnapshot(snap);
  }
  scopes.clear();
  healedIds.clear();
  resetSessionReleaseGens();
}

onSessionCacheRelease((sessionId) => {
  deleteSessionUiSnapshotEverywhere(sessionId);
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
  return {
    mode: saved.mode,
    open: saved.open,
    disclosures: new Map(saved.disclosures),
  };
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
  snap.groups.set(key, {
    mode: value.mode,
    open: value.open,
    disclosures: new Map(value.disclosures),
  });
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
  if (!ctx || !key) return;
  const snap = ensureSessionUiSnapshot(ctx.scopeKey, ctx.sessionId);
  if (!snap) return;
  snap.rows.set(key, open);
}
