/**
 * Browser-First opt-in shell state (default false): `?browserFirst=1|0` parsing/cleanup,
 * Server + Account + Project scoped local logical workspaces, foreground Super Agent selection,
 * and stale workbench-window route cleanup. Storage is injectable for Node tests.
 */
import { useSyncExternalStore } from "react";
import type { Location } from "react-router";
import type { AgentSummary, AppCenterLayout } from "@prismshadow/penguin-server/api";
import { APP_CENTER_PATH } from "./app-center-path";
import { WINDOW_AT_PARAM, WINDOW_PARAM, windowInFront } from "./app-window-address";
import { isConversationAgent } from "./builtin-agents";
import { INSTALL_ID_KEY } from "./install-scope";

export interface BrowserFirstStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const BROWSER_FIRST_STORAGE_KEY = "penguin.browserFirst.enabled";
export const BROWSER_FIRST_SCOPE_PREFIX = "penguin.browserFirst.scope.";
export const BROWSER_FIRST_QUERY_PARAM = "browserFirst";

export interface BrowserFirstScope {
  serverId: string;
  projectId: string;
  accountId?: string | null | undefined;
}

export interface LogicalWorkspace {
  id: string;
  name: string;
  pageKeys: readonly string[];
  source: "local" | "folder";
  hostAgentId?: string | null;
}

export interface BrowserFirstScopeState {
  activeWorkspaceId: string | null;
  workspaces: readonly LogicalWorkspace[];
  superAgentId: string | null;
}

export const EMPTY_BROWSER_FIRST_SCOPE_STATE: BrowserFirstScopeState = {
  activeWorkspaceId: null,
  workspaces: [],
  superAgentId: null,
};

const WINDOW_CLEAR_PARAMS = [
  WINDOW_PARAM,
  WINDOW_AT_PARAM,
  "beside",
  "fromCatalog",
  "besideMachine",
  "besideProject",
] as const;

function resolveStorage(storage?: BrowserFirstStorage | null): BrowserFirstStorage | null {
  if (storage !== undefined) return storage;
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function readItem(key: string, storage?: BrowserFirstStorage | null): string | null {
  try {
    return resolveStorage(storage)?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeItem(key: string, value: string | null, storage?: BrowserFirstStorage | null): void {
  const store = resolveStorage(storage);
  if (store === null) return;
  try {
    if (value === null) store.removeItem(key);
    else store.setItem(key, value);
  } catch {
    /* best-effort persistence */
  }
}

export function resolveBrowserFirstServerId(
  storage?: BrowserFirstStorage | null,
  origin?: string | null,
): string {
  const raw =
    origin !== undefined
      ? origin
      : typeof window !== "undefined" && typeof window.location?.origin === "string"
        ? window.location.origin
        : null;
  const base = raw !== null && raw !== "" && raw !== "null" ? raw : "local";
  const installId = readItem(INSTALL_ID_KEY, storage);
  return installId !== null && installId !== "" ? `${base}@${installId}` : base;
}

export function browserFirstConnectionId(
  serverId: string,
  accountId?: string | null,
): string | null {
  const server = serverId.trim();
  if (server === "") return null;
  const account = accountId?.trim() ?? "";
  return `${encodeURIComponent(server)}/${account !== "" ? `u:${encodeURIComponent(account)}` : "anon"}`;
}

export function browserFirstScopeId(scope: BrowserFirstScope | null): string | null {
  if (scope === null) return null;
  const conn = browserFirstConnectionId(scope.serverId, scope.accountId);
  const projectId = scope.projectId.trim();
  return conn === null || projectId === "" ? null : `${conn}/${encodeURIComponent(projectId)}`;
}

export function browserFirstStorageKey(scope: BrowserFirstScope | null): string | null {
  const id = browserFirstScopeId(scope);
  return id === null ? null : `${BROWSER_FIRST_SCOPE_PREFIX}${id}`;
}

/** Strips active workbench window or standalone `/app/*` routes back to `/apps`; null otherwise. */
export function clearWorkbenchWindowUrl(
  location: Pick<Location, "pathname" | "search" | "hash">,
): string | null {
  if (location.pathname === "/app" || location.pathname.startsWith("/app/")) {
    return APP_CENTER_PATH;
  }
  if (windowInFront(location) === null) return null;
  const params = new URLSearchParams(location.search);
  for (const name of WINDOW_CLEAR_PARAMS) params.delete(name);
  const query = params.toString();
  return `${location.pathname}${query === "" ? "" : `?${query}`}${location.hash}`;
}

const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};

export function isBrowserFirstEnabled(storage?: BrowserFirstStorage | null): boolean {
  return readItem(BROWSER_FIRST_STORAGE_KEY, storage) === "1";
}

export function setBrowserFirstEnabled(
  enabled: boolean,
  storage?: BrowserFirstStorage | null,
): void {
  writeItem(BROWSER_FIRST_STORAGE_KEY, enabled ? "1" : "0", storage);
  if (storage === undefined) notify();
}

export function useBrowserFirstEnabled(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => isBrowserFirstEnabled(),
    () => false,
  );
}

export function parseBrowserFirstQuery(search: string): boolean | null {
  const value = new URLSearchParams(search).get(BROWSER_FIRST_QUERY_PARAM);
  if (value === null) return null;
  const lower = value.trim().toLowerCase();
  if (lower === "1" || lower === "true") return true;
  if (lower === "0" || lower === "false") return false;
  return null;
}

/** Removes `browserFirst` from the query string while preserving all other params and hash; null when absent. */
export function clearBrowserFirstQuery(
  location: Pick<Location, "pathname" | "search" | "hash">,
): string | null {
  const params = new URLSearchParams(location.search);
  if (!params.has(BROWSER_FIRST_QUERY_PARAM)) return null;
  params.delete(BROWSER_FIRST_QUERY_PARAM);
  const query = params.toString();
  return `${location.pathname}${query === "" ? "" : `?${query}`}${location.hash}`;
}

function normalizeScopeState(raw: unknown): BrowserFirstScopeState {
  if (raw === null || typeof raw !== "object") return EMPTY_BROWSER_FIRST_SCOPE_STATE;
  const doc = raw as Record<string, unknown>;
  const seen = new Set<string>();
  const workspaces: LogicalWorkspace[] = [];
  if (Array.isArray(doc.workspaces)) {
    for (const item of doc.workspaces) {
      if (item === null || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const id = typeof rec.id === "string" ? rec.id.trim() : "";
      const name = typeof rec.name === "string" ? rec.name.trim() : "";
      if (id === "" || name === "" || seen.has(id)) continue;
      seen.add(id);
      const pageKeys = Array.isArray(rec.pageKeys)
        ? [...new Set(rec.pageKeys.filter((k): k is string => typeof k === "string" && k !== ""))]
        : [];
      const hostAgentId = typeof rec.hostAgentId === "string" ? rec.hostAgentId : null;
      workspaces.push({ id, name, pageKeys, source: "local", hostAgentId });
    }
  }
  const activeWorkspaceId =
    typeof doc.activeWorkspaceId === "string" && doc.activeWorkspaceId.trim() !== ""
      ? doc.activeWorkspaceId
      : null;
  const superAgentId =
    typeof doc.superAgentId === "string" && doc.superAgentId.trim() !== ""
      ? doc.superAgentId
      : null;
  return { activeWorkspaceId, workspaces, superAgentId };
}

export function loadBrowserFirstScopeState(
  scope: BrowserFirstScope | null,
  storage?: BrowserFirstStorage | null,
): BrowserFirstScopeState {
  const key = browserFirstStorageKey(scope);
  if (key === null) return EMPTY_BROWSER_FIRST_SCOPE_STATE;
  const raw = readItem(key, storage);
  if (raw === null) return EMPTY_BROWSER_FIRST_SCOPE_STATE;
  try {
    return normalizeScopeState(JSON.parse(raw));
  } catch {
    return EMPTY_BROWSER_FIRST_SCOPE_STATE;
  }
}

export function saveBrowserFirstScopeState(
  scope: BrowserFirstScope | null,
  state: BrowserFirstScopeState,
  storage?: BrowserFirstStorage | null,
): void {
  const key = browserFirstStorageKey(scope);
  if (key === null) return;
  writeItem(
    key,
    JSON.stringify({
      activeWorkspaceId: state.activeWorkspaceId,
      workspaces: state.workspaces
        .filter((w) => w.source === "local")
        .map(({ id, name, pageKeys, hostAgentId }) => ({ id, name, pageKeys, hostAgentId })),
      superAgentId: state.superAgentId,
    }),
    storage,
  );
}

export function createLogicalWorkspace(
  state: BrowserFirstScopeState,
  rawName: string,
  explicitId?: string,
): BrowserFirstScopeState {
  const name = rawName.trim();
  if (name === "") return state;
  let id = explicitId?.trim() ?? "";
  if (id === "") {
    let n = state.workspaces.length + 1;
    const stamp = Date.now().toString(36);
    id = `ws-${stamp}-${n}`;
    while (state.workspaces.some((w) => w.id === id)) id = `ws-${stamp}-${++n}`;
  }
  if (state.workspaces.some((w) => w.id === id)) return state;
  const hostAgentId = state.workspaces.find((w) => w.id === state.activeWorkspaceId)?.hostAgentId
    ?? state.superAgentId;
  return {
    ...state,
    activeWorkspaceId: id,
    workspaces: [...state.workspaces, { id, name, pageKeys: [], source: "local", hostAgentId }],
  };
}

export function deleteLogicalWorkspace(
  state: BrowserFirstScopeState,
  workspaceId: string,
): BrowserFirstScopeState {
  if (!state.workspaces.some((w) => w.id === workspaceId)) return state;
  return {
    ...state,
    activeWorkspaceId: state.activeWorkspaceId === workspaceId ? null : state.activeWorkspaceId,
    workspaces: state.workspaces.filter((w) => w.id !== workspaceId),
  };
}

export function addPageToWorkspace(
  state: BrowserFirstScopeState,
  workspaceId: string,
  pageKey: string,
): BrowserFirstScopeState {
  const key = pageKey.trim();
  if (key === "") return state;
  let changed = false;
  const workspaces = state.workspaces.map((ws) => {
    if (ws.id !== workspaceId || ws.source !== "local" || ws.pageKeys.includes(key)) return ws;
    changed = true;
    return { ...ws, pageKeys: [...ws.pageKeys, key] };
  });
  return changed ? { ...state, workspaces } : state;
}

export function togglePageInWorkspace(
  state: BrowserFirstScopeState,
  workspaceId: string,
  pageKey: string,
): BrowserFirstScopeState {
  if (pageKey === "") return state;
  let changed = false;
  const workspaces = state.workspaces.map((ws) => {
    if (ws.id !== workspaceId) return ws;
    changed = true;
    const has = ws.pageKeys.includes(pageKey);
    return {
      ...ws,
      pageKeys: has ? ws.pageKeys.filter((k) => k !== pageKey) : [...ws.pageKeys, pageKey],
    };
  });
  return changed ? { ...state, workspaces } : state;
}

export function selectLogicalWorkspace(
  state: BrowserFirstScopeState,
  workspaceId: string | null,
  allWorkspaces: readonly LogicalWorkspace[] = state.workspaces,
): BrowserFirstScopeState {
  if (workspaceId !== null && !allWorkspaces.some((w) => w.id === workspaceId)) {
    return state.activeWorkspaceId === null ? state : { ...state, activeWorkspaceId: null };
  }
  return state.activeWorkspaceId === workspaceId
    ? state
    : { ...state, activeWorkspaceId: workspaceId };
}

export function resolveForegroundSuperAgent<T extends Pick<AgentSummary, "agentId" | "system">>(
  agents: readonly T[],
  preferredAgentId: string | null,
): T | null {
  const candidates = agents.filter(isConversationAgent);
  if (candidates.length === 0) return null;
  return (
    (preferredAgentId !== null
      ? candidates.find((a) => a.agentId === preferredAgentId)
      : undefined) ??
    candidates.find((a) => a.agentId === "default_agent") ??
    candidates[0] ??
    null
  );
}

export function deriveAppCenterWorkspaces(
  layout: AppCenterLayout | null,
): readonly LogicalWorkspace[] {
  if (layout === null) return [];
  const out: LogicalWorkspace[] = [];
  for (const item of layout.items) {
    if (item.type === "folder" && item.name.trim() !== "") {
      out.push({
        id: `folder:${item.id}`,
        name: item.name.trim(),
        pageKeys: item.apps,
        source: "folder",
      });
    }
  }
  return out;
}

export function tabsForWorkspace<T extends { key: string; running: boolean }>(
  tabs: readonly T[],
  workspace: LogicalWorkspace | null,
): T[] {
  const subset =
    workspace === null ? [...tabs] : tabs.filter((tab) => workspace.pageKeys.includes(tab.key));
  return [...subset.filter((tab) => tab.running), ...subset.filter((tab) => !tab.running)];
}
