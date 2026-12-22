/**
 * The conversations that wait for the person: a tool call of theirs asks for an approval. Pure
 * rules; the sidebar's line, the phone's menu button and the system notification read them through
 * state/use-waiting-sessions.ts and state/use-completion-notifications.ts. Which conversations
 * count is `waitsForPerson`'s to say.
 */
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { waitsForPerson } from "./session-grouping";

/**
 * Those waiting, the one that has waited longest first, but for the open one. If that waits too,
 * they start with the one after it, so that opening the first again and again reaches them all.
 */
export function waitingSessions(
  sessions: readonly SessionInfo[],
  openId: string | null = null,
): SessionInfo[] {
  const all = sessions
    .filter(waitsForPerson)
    .sort(
      (a, b) =>
        a.lastActiveAt.localeCompare(b.lastActiveAt) || a.sessionId.localeCompare(b.sessionId),
    );
  const open = all.findIndex((s) => s.sessionId === openId);
  return open < 0 ? all : [...all.slice(open + 1), ...all.slice(0, open)];
}

/**
 * Says of each conversation once that it started to wait. The first list says nothing: it only
 * tells where things already stand. `null` is a list still loading (a start, another Project).
 */
export function createWaitingTracker(): { observe(ids: readonly string[] | null): string[] } {
  let known: ReadonlySet<string> | null = null;
  return {
    observe(ids) {
      const before = known;
      known = ids && new Set(ids);
      return before && ids ? ids.filter((id) => !before.has(id)) : [];
    },
  };
}
