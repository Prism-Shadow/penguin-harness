/**
 * The selected Session's usage row — the server-priced cost and Token buckets behind the
 * header's cost chip and the details popover — read from the server that records it.
 *
 * A Session's usage is recorded by the server it runs on: a Session on a machine records it in
 * that machine's database, priced there per tier (the off-peak rate where the price changes by
 * the hour). Asked of this server, such a Session has no row, and the chip would keep its own
 * running estimate at the stored rate instead. So the row is read from the machine the Session
 * lives on (lib/session-machines.ts), or from this server for one of its own.
 */
import type { SessionInfo, UsageGroupRow } from "@prismshadow/penguin-server/api";
import { api, machineForSession } from "@prismshadow/penguin-web/internal";

/** The Session's row of its Agent's per-Session usage, or null when its server has none yet. */
export async function readSessionUsage(
  projectId: string,
  session: Pick<SessionInfo, "sessionId" | "agentId">,
): Promise<UsageGroupRow | null> {
  const res = await api.getUsage(
    projectId,
    { groupBy: "session", agentId: session.agentId },
    machineForSession(session.sessionId),
  );
  return res.groups.find((g) => g.key === session.sessionId) ?? null;
}
