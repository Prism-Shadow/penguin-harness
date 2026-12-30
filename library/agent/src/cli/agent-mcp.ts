/**
 * `penguin agent mcp`: which MCP servers an agent is signed in to, and signing it in and out.
 *
 *   penguin agent mcp ls --agent-id <id> [--project-id <id>] [--json] [--server <url>]
 *   penguin agent mcp login <server> --agent-id <id> …
 *   penguin agent mcp logout <server> --agent-id <id> …
 *
 * `login` says on which host the approval is asked for and prints the page's address. Then it waits
 * for the browser to come back to the server, and meanwhile takes the address the browser ended on
 * from stdin, for one that can't come back. No command prints a token.
 *
 * `login` and `logout` are the Project owner's and take a person's sign-in, like the writes of
 * `penguin agent api`.
 */
import { createInterface } from "node:readline";
import type { Command } from "commander";
import type {
  McpSignInFlowResponse,
  McpSignInsResponse,
  McpSignInStartResponse,
  McpSignOutResponse,
} from "@prismshadow/penguin-library-mcp/types";
import { ApiError, resolveProjectId, ServerClient } from "@prismshadow/penguin-library-cli/client";
import { resolveConnection } from "@prismshadow/penguin-library-cli/connection";
import { renderTable } from "@prismshadow/penguin-library-cli/table";
import type { AgentMessages } from "./agent.messages.js";

const enc = encodeURIComponent;
const POLL_MS = 2_000;

interface AgentMcpOpts {
  agentId: string;
  projectId?: string;
  json?: boolean;
  server?: string;
}

/** `human_required` that is left after the client's own retry becomes the line saying what to run. */
async function asPerson<T>(t: AgentMessages, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (err instanceof ApiError && err.code === "human_required") {
      throw new Error(t.agent.mcpPersonRequired());
    }
    throw err;
  }
}

/** Waits until the sign-in is over: asks the server, and hands it what is pasted meanwhile. */
async function finished(client: ServerClient, flow: string): Promise<McpSignInFlowResponse> {
  const lines = createInterface({ input: process.stdin });
  let timer: NodeJS.Timeout | undefined;
  const pasted = async (): Promise<McpSignInFlowResponse> => {
    for await (const line of lines) {
      if (line.trim() === "") continue;
      try {
        return await client.request("POST", `${flow}/paste`, { url: line.trim() });
      } catch (err) {
        if (!(err instanceof ApiError) || err.code !== "mcp_oauth_wrong_address") throw err;
        process.stderr.write(`${err.message}\n`);
      }
    }
    // The input ended without an address: the browser's way back is left.
    return new Promise(() => {});
  };
  const polled = async (): Promise<McpSignInFlowResponse> => {
    for (;;) {
      await new Promise((resolve) => (timer = setTimeout(resolve, POLL_MS)));
      const answer = await client.request<McpSignInFlowResponse>("GET", flow);
      if (answer.status !== "pending") return answer;
    }
  };
  try {
    return await Promise.race([pasted(), polled()]);
  } finally {
    clearTimeout(timer);
    lines.close();
  }
}

export function registerAgentMcpCommands(agent: Command, t: AgentMessages): void {
  const mcp = agent.command("mcp").description(t.agent.mcpDesc);
  /** The options every command takes. */
  const forAgent = (cmd: Command): Command =>
    cmd
      .requiredOption("--agent-id <id>", t.common.agentId)
      .option("--project-id <id>", t.common.projectId)
      .option("--json", t.common.json)
      .option("--server <url>", t.common.server);
  const connect = async (opts: AgentMcpOpts) => {
    const projectId = resolveProjectId(opts.projectId);
    const agentId = String(opts.agentId).trim();
    return {
      ref: `${projectId}/${agentId}`,
      path: `/api/projects/${enc(projectId)}/agents/${enc(agentId)}/mcp-oauth`,
      client: new ServerClient(await resolveConnection({ server: opts.server }, t), t),
    };
  };

  forAgent(mcp.command("ls").description(t.agent.mcpLsDesc)).action(async (opts: AgentMcpOpts) => {
    const { client, path, ref } = await connect(opts);
    const res = await client.request<McpSignInsResponse>("GET", path);
    if (opts.json === true) {
      process.stdout.write(`${JSON.stringify(res)}\n`);
      return;
    }
    if (res.servers.length === 0) {
      process.stdout.write(`${t.agent.mcpEmpty(ref)}\n`);
      return;
    }
    const rows = res.servers.map(({ name, signedIn, account, missingScopes }) => [
      name,
      !signedIn
        ? t.agent.mcpNeedsSignIn()
        : missingScopes !== undefined
          ? t.agent.mcpWantsMore(missingScopes)
          : t.agent.mcpIsSignedIn(),
      account?.issuerHost ?? "",
      account?.signedInBy ?? "",
    ]);
    const header = [
      t.agent.colName(),
      t.agent.mcpColState(),
      t.agent.mcpColApprovedOn(),
      t.agent.mcpColSignedInBy(),
    ];
    process.stdout.write(`${renderTable(header, rows)}\n`);
  });

  forAgent(mcp.command("login <server>").description(t.agent.mcpLoginDesc)).action(
    async (name: string, opts: AgentMcpOpts) => {
      const { client, path, ref } = await connect(opts);
      const answer = await asPerson(t, async () => {
        const started = await client.request<McpSignInStartResponse>(
          "POST",
          `${path}/servers/${enc(name)}/start`,
        );
        const { authorizationHost, serverHost, scopes, authorizeUrl, flowId } = started;
        // On stderr, so that stdout holds the outcome alone.
        process.stderr.write(
          `${t.agent.mcpApproveOn(authorizationHost, serverHost, scopes)}\n\n${authorizeUrl}\n\n${t.agent.mcpWaiting()}\n`,
        );
        return finished(client, `${path}/flows/${enc(flowId)}`);
      });
      if (answer.status === "error") throw new Error(answer.message);
      process.stdout.write(
        opts.json === true
          ? `${JSON.stringify({ server: name, signedIn: true })}\n`
          : `${t.agent.mcpSignedIn(name, ref)}\n`,
      );
    },
  );

  forAgent(mcp.command("logout <server>").description(t.agent.mcpLogoutDesc)).action(
    async (name: string, opts: AgentMcpOpts) => {
      const { client, path, ref } = await connect(opts);
      const res = await asPerson(t, () =>
        client.request<McpSignOutResponse>("DELETE", `${path}/servers/${enc(name)}`),
      );
      if (opts.json === true) {
        process.stdout.write(`${JSON.stringify(res)}\n`);
        return;
      }
      const line = res.signedOut
        ? t.agent.mcpSignedOut(name, ref)
        : t.agent.mcpWasNotSignedIn(name);
      process.stdout.write(`${line}\n`);
    },
  );
}
