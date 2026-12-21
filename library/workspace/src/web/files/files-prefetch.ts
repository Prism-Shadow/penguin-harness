/**
 * Short-TTL single-use prefetch cache for opening a Workspace file from a chat message.
 *
 * Clicking a file chip/link in chat defers opening the dock (`createDeferredAction`) so Frame 1
 * paints the click response immediately (`responseMs` ~7 ms). Starting the read-only directory
 * listings and text preview fetch synchronously on click overlaps HTTP I/O with Frame 1 paint,
 * so `WorkspaceBrowser` consumes already-in-flight or settled promises as soon as it mounts.
 */
import type { WorkspaceFilesResponse } from "@prismshadow/penguin-server/api";
import {
  ancestorDirs,
  baseName,
  fetchTextPreview,
  filesApi,
  filesScopeKey,
  parentDir,
  previewKindFor,
  type FilesScope,
} from "@prismshadow/penguin-web/internal";

type TextPreviewValue = Awaited<ReturnType<typeof fetchTextPreview>>;

const PREFETCH_TTL_MS = 5_000;
const MAX_ENTRIES = 32;

interface CacheEntry<T> {
  promise: Promise<T>;
  at: number;
  /** Click request token owning this prefetch (null for untokenized direct calls). */
  token: object | null;
}

const dirCache = new Map<string, CacheEntry<WorkspaceFilesResponse>>();
const previewCache = new Map<string, CacheEntry<TextPreviewValue>>();
const mountedScopes = new Map<string, number>();

/** Tracks active mounted `WorkspaceBrowser` instances per scope so click prefetch skips already-listed ancestors. */
export function registerMountedFilesScope(scopeKey: string): void {
  mountedScopes.set(scopeKey, (mountedScopes.get(scopeKey) ?? 0) + 1);
}

export function unregisterMountedFilesScope(scopeKey: string): void {
  const next = (mountedScopes.get(scopeKey) ?? 1) - 1;
  if (next <= 0) mountedScopes.delete(scopeKey);
  else mountedScopes.set(scopeKey, next);
}

function prune<T>(map: Map<string, CacheEntry<T>>, now: number): void {
  for (const [key, entry] of map) {
    if (now - entry.at > PREFETCH_TTL_MS) map.delete(key);
  }
  while (map.size > MAX_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

function dirKey(scopeKey: string, dir: string): string {
  return `${scopeKey}\0${dir}`;
}

function previewKey(url: string, sniff: boolean): string {
  return `${url}\0${sniff ? "1" : "0"}`;
}

/**
 * Starts read-only directory listings (`""` and ancestors of `path`) and text preview fetch
 * for `path` so `WorkspaceBrowser` can consume them when the dock mounts on the next frame.
 * Safe to fire-and-forget from a click handler; unused rejections are swallowed cleanly.
 *
 * Every click unconditionally starts fresh requests (never reusing a stale unconsumed entry
 * from an earlier click) and tags them with `token` so only the matching click's `openRequest`
 * may consume them.
 */
export function prefetchWorkspaceFile(scope: FilesScope, path: string, token?: object): void {
  const now = Date.now();
  prune(dirCache, now);
  prune(previewCache, now);

  const scopeKey = filesScopeKey(scope);
  const files = filesApi(scope);
  const owner = token ?? null;

  // When the Workspace panel for this scope is already mounted, `""` and earlier ancestors are
  // already listed — `locate()` only re-lists `parentDir(path)`, so avoid wasted list requests.
  const dirs = mountedScopes.has(scopeKey)
    ? new Set<string>([parentDir(path)])
    : new Set<string>(["", ...ancestorDirs(path)]);
  for (const dir of dirs) {
    const key = dirKey(scopeKey, dir);
    const promise = files.list(dir);
    // Prevent unhandledrejection if the user navigates away before the dock mounts.
    void promise.catch(() => {});
    dirCache.set(key, { promise, at: now, token: owner });
  }

  const kind = previewKindFor(baseName(path));
  if (kind === "text" || kind === "md" || kind === "html" || kind === "unknown") {
    const sniff = kind === "unknown";
    const url = files.fileUrl(path);
    const key = previewKey(url, sniff);
    const promise = fetchTextPreview(url, sniff);
    void promise.catch(() => {});
    previewCache.set(key, { promise, at: now, token: owner });
  }
}

/** Discards any unconsumed prefetches owned by `token` (e.g. cancelled or declined click). */
export function discardPrefetchToken(token: object | null | undefined): void {
  if (!token) return;
  for (const [key, entry] of [...dirCache]) {
    if (entry.token === token) dirCache.delete(key);
  }
  for (const [key, entry] of [...previewCache]) {
    if (entry.token === token) previewCache.delete(key);
  }
}

/** Consumes a fresh prefetched directory listing once for the matching click token, or returns null. */
export function takePrefetchedDir(
  scopeKey: string,
  dir: string,
  token?: object | null,
): Promise<WorkspaceFilesResponse> | null {
  const key = dirKey(scopeKey, dir);
  const entry = dirCache.get(key);
  if (!entry) return null;
  if (entry.token !== null && entry.token !== (token ?? null)) return null;
  dirCache.delete(key);
  if (Date.now() - entry.at > PREFETCH_TTL_MS) return null;
  return entry.promise;
}

/** Consumes a fresh prefetched text preview once for the matching click token, or returns null. */
export function takePrefetchedTextPreview(
  url: string,
  sniff: boolean,
  token?: object | null,
): Promise<TextPreviewValue> | null {
  const key = previewKey(url, sniff);
  const entry = previewCache.get(key);
  if (!entry) return null;
  if (entry.token !== null && entry.token !== (token ?? null)) return null;
  previewCache.delete(key);
  if (Date.now() - entry.at > PREFETCH_TTL_MS) return null;
  return entry.promise;
}

/** Clears cached prefetch promises and mounted-scope trackers (test-only). */
export function clearFilesPrefetchForTest(): void {
  dirCache.clear();
  previewCache.clear();
  mountedScopes.clear();
}
