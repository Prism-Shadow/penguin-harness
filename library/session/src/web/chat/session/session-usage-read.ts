/**
 * The selected Session's usage row — the server-priced cost and Token buckets behind the
 * header's cost chip and the details popover — read from the server that records it.
 *
 * A Session's usage is recorded by the server it runs on: a Session on a machine records it in
 * that machine's database, priced there per tier (the off-peak rate where the price changes by
 * the hour). Asked of this server, such a Session has no row, and the chip would keep its own
 * running estimate at the stored rate instead. So the row is read from the machine the Session
 * lives on (lib/session-machines.ts), or from this server for one of its own.
 *
 * The row is the Session's own read (`usage/sessions/:sessionId`), not its Agent's whole
 * per-Session list: that list grows with every conversation the Agent has had, and the header
 * asks on every conversation open.
 */
import type { SessionInfo, UsageGroupRow } from "@prismshadow/penguin-server/api";
import { ApiError, api, machineForSession } from "@prismshadow/penguin-web/internal";

/** The Session's usage row, or null when its server has none yet. */
export async function readSessionUsage(
  projectId: string,
  session: Pick<SessionInfo, "sessionId" | "agentId">,
): Promise<UsageGroupRow | null> {
  const server = machineForSession(session.sessionId);
  try {
    return (await api.getSessionUsage(projectId, session.sessionId, server)).usage;
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 404 || server === null) throw err;
  }
  // compat(1.0): a machine on a server from before the per-Session read answers it 404; its
  // row is then taken out of the Agent's per-Session list, as before. See
  // changelog/unreleased/2026-12-14-backward-compatibility.md.
  const res = await api.getUsage(
    projectId,
    { groupBy: "session", agentId: session.agentId },
    server,
  );
  return res.groups.find((g) => g.key === session.sessionId) ?? null;
}
