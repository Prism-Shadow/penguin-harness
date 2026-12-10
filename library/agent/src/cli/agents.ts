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

export async function listAgentSessions(
  client: ServerClient,
  projectId: string,
  agentId: string,
): Promise<SessionInfo[]> {
  const res = await client.request<SessionsResponse>(
    "GET",
    `/api/projects/${enc(projectId)}/agents/${enc(agentId)}/sessions`,
    undefined,
  );
  return res.sessions;
}
