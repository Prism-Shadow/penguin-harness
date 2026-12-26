/**
 * Shared in-memory session cache release signal used across `chat/` and `session-list/`
 * without creating cross-feature imports.
 *
 * When a session is deleted or archived (from the sidebar, archived stub, workspace-group
 * archive, or user-channel server events), calling `releaseSessionCache(sessionId)`:
 * 1. Bumps a bounded monotonic release generation for `sessionId`, so any mounted hook
 *    unmounting as a result of the action skips parking its stream or re-saving UI state.
 * 2. Notifies registered cache owners (`session-ui-state`, `use-session-stream`) to drop
 *    UI snapshots and close/dispose parked streams immediately.
 */

const MAX_RELEASE_GENS = 256;

const sessionReleaseGen = new Map<string, number>();
const releaseListeners = new Set<(sessionId: string) => void>();

export function getSessionReleaseGen(sessionId: string | null): number {
  if (!sessionId) return 0;
  return sessionReleaseGen.get(sessionId) ?? 0;
}

export function onSessionCacheRelease(listener: (sessionId: string) => void): () => void {
  releaseListeners.add(listener);
  return () => {
    releaseListeners.delete(listener);
  };
}

export function releaseSessionCache(sessionId: string | null): void {
  if (!sessionId) return;
  const next = (sessionReleaseGen.get(sessionId) ?? 0) + 1;
  sessionReleaseGen.delete(sessionId);
  sessionReleaseGen.set(sessionId, next);
  while (sessionReleaseGen.size > MAX_RELEASE_GENS) {
    const oldest = sessionReleaseGen.keys().next().value;
    if (oldest === undefined) break;
    sessionReleaseGen.delete(oldest);
  }
  for (const listener of [...releaseListeners]) {
    listener(sessionId);
  }
}

export function resetSessionReleaseGens(): void {
  sessionReleaseGen.clear();
}
