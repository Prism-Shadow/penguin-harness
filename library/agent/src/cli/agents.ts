/**
 * Agent listing helpers the resource commands and the session commands share: the agents
 * summary (one entry per agent of the project) and the per-agent session listing.
 * DTO shapes come from the agent domain's types (the server's api/types.ts originals;
 * copies live with the contract, drained in the api restack).
 */
import type { SessionInfo } from "@prismshadow/penguin-library-session";
import type { AgentSummary, AgentsResponse } from "../types.js";
import type { ServerClient } from "@prismshadow/penguin-library-cli/client";

const enc = encodeURIComponent;

/**
 * From packages/server (api/types.ts) SessionsResponse, the slice the CLI reads: the page.
 * The counts this response also carries (`counts` and the per-workspace totals, the trace
 * domain's SessionCategoryCounts) stay unnamed — no command here reads them.
 */
interface SessionsResponse {
  sessions: SessionInfo[];
}

export async function listAgents(client: ServerClient, projectId: string): Promise<AgentSummary[]> {
  const res = await client.request<AgentsResponse>("GET", `/api/projects/${enc(projectId)}/agents`);
  return res.agents;
}

/**
 * The agent's conversations, most recently active first — the order `session ls` prints and
 * the first row of which is what `chat --resume`, `session log`, `session input` and
 * `session rename` take when no session is named. A `subagent` or `company` Session is left
 * out: it is in no list of the person's (its parent's Agent panel and company mode open it),
 * so it is neither listed nor taken as the latest. Archived Sessions stay in, for `-a`; the
 * latest is taken from the others (`latestSession`).
 */
export async function listAgentSessions(
  client: ServerClient,
  projectId: string,
  agentId: string,
): Promise<SessionInfo[]> {
  const res = await client.request<SessionsResponse>(
    "GET",
    `/api/projects/${enc(projectId)}/agents/${enc(agentId)}/sessions?order=activity`,
    undefined,
  );
  return res.sessions.filter((s) => s.source !== "subagent" && s.source !== "company");
}

/** The Session a command that names none acts on: the most recent one that is not archived. */
export function latestSession(sessions: readonly SessionInfo[]): SessionInfo | undefined {
  return sessions.find((s) => s.category !== "archived");
}

/**
 * The server's activity order (`order=activity`): `lastActiveAt` descending, ties broken by
 * `sessionId` descending, both compared by code point — what merging several agents' listings
 * into one needs to keep the order each of them came in.
 */
export function compareSessionActivity(
  a: Pick<SessionInfo, "lastActiveAt" | "sessionId">,
  b: Pick<SessionInfo, "lastActiveAt" | "sessionId">,
): number {
  if (a.lastActiveAt !== b.lastActiveAt) return a.lastActiveAt > b.lastActiveAt ? -1 : 1;
  if (a.sessionId !== b.sessionId) return a.sessionId > b.sessionId ? -1 : 1;
  return 0;
}
