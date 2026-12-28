/**
 * `penguin agent mcp` — which MCP servers an agent is signed in to, and signing it in and out: the
 * Agent page's MCP block for a terminal.
 *
 *   penguin agent mcp ls --agent-id <id> [--project-id <id>] [--json] [--server <url>]
 *   penguin agent mcp login <server> --agent-id <id> [--paste] [--project-id <id>] [--json] [--server <url>]
 *   penguin agent mcp logout <server> --agent-id <id> [--project-id <id>] [--json] [--server <url>]
 *
 * `ls` lists the agent's http / sse servers and asks the ones nothing is known about whether they
 * want a sign-in. `login` says on which host the approval is asked for and prints the page's
 * address, then waits for the browser to come back to the server. Where it can't come back — a
 * server on another machine, or `--paste` — the address the browser ended on is read from stdin;
 * a terminal may paste it at any time. No command prints a token.
 *
 * `login` and `logout` are the Project owner's and take a person's sign-in: like the writes of
 * `penguin agent api`, the local API token is refused with 403 `human_required`, and outside a
 * Session the client retries as the stored `penguin auth login`.
 */
import { createInterface, type Interface } from "node:readline";
import type { Command } from "commander";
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
  paste?: boolean;
}

/** The answers of the server's MCP sign-in routes, as far as these commands read them. */
interface SignInItem {
  name: string;
  state: string;
  account?: { issuerHost: string; signedInBy?: string };
  wantedScopes?: string[];
}
interface StartAnswer {
  flowId: string;
  authorizeUrl: string;
  authorizationHost: string;
  serverHost: string;
  mode: "callback" | "manual";
  scopes: string[];
}
interface FlowAnswer {
  status: "pending" | "done" | "error";
  error?: string;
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

/**
 * Waits until the sign-in is over: asks the server while a redirect can still arrive, and takes
 * pasted addresses meanwhile. A pasted address that isn't this sign-in's is said and asked again.
 */
async function finished(
  client: ServerClient,
  path: string,
  started: StartAnswer,
  t: AgentMessages,
): Promise<FlowAnswer> {
  const flow = `${path}/flows/${enc(started.flowId)}`;
  const byHand = started.mode === "manual";
  const reads = byHand || process.stdin.isTTY === true;
  const lines: Interface | null = reads ? createInterface({ input: process.stdin }) : null;
  let timer: NodeJS.Timeout | undefined;
  const pasted = async (): Promise<FlowAnswer> => {
    for await (const line of lines!) {
      if (line.trim() === "") continue;
      try {
        return await client.request<FlowAnswer>("POST", `${flow}/paste`, { url: line.trim() });
      } catch (err) {
        if (!(err instanceof ApiError) || err.code !== "mcp_oauth_wrong_address") throw err;
        process.stderr.write(`${err.message}\n`);
      }
    }
    // The input ended without an address: only the redirect is left, if there can be one.
    if (byHand) throw new Error(t.agent.mcpNoAddress());
    return new Promise(() => {});
  };
  const polled = async (): Promise<FlowAnswer> => {
    for (;;) {
      await new Promise((resolve) => (timer = setTimeout(resolve, POLL_MS)));
      const answer = await client.request<FlowAnswer>("GET", flow);
      if (answer.status !== "pending") return answer;
    }
  };
  try {
    const ways = [...(reads ? [pasted()] : []), ...(byHand ? [] : [polled()])];
    for (const way of ways) way.catch(() => undefined);
    return await Promise.race(ways);
  } finally {
    clearTimeout(timer);
    lines?.close();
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
    const res = await client.request<{ servers: SignInItem[] }>("GET", `${path}?check=1`);
    if (opts.json === true) {
      process.stdout.write(`${JSON.stringify(res)}\n`);
      return;
    }
    if (res.servers.length === 0) {
      process.stdout.write(`${t.agent.mcpEmpty(ref)}\n`);
      return;
    }
    const rows = res.servers.map(({ name, state, account, wantedScopes = [] }) => [
      name,
      wantedScopes.length > 0
        ? t.agent.mcpWantsMore(wantedScopes)
        : (t.agent.mcpStates[state] ?? state),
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

  forAgent(mcp.command("login <server>").description(t.agent.mcpLoginDesc))
    .option("--paste", t.agent.mcpPasteOpt)
    .action(async (name: string, opts: AgentMcpOpts) => {
      const { client, path, ref } = await connect(opts);
      await asPerson(t, async () => {
        const started = await client
          .request<StartAnswer>("POST", `${path}/servers/${enc(name)}/start`, {
            mode: opts.paste === true ? "manual" : "callback",
          })
          .catch((err: unknown) => {
            const code = err instanceof ApiError ? err.code.replace(/^mcp_oauth_/, "") : "";
            throw Object.hasOwn(t.agent.mcpErrors, code) ? new Error(t.agent.mcpErrors[code]) : err;
          });
        // On stderr, so that stdout holds the outcome alone.
        const { authorizationHost, serverHost, scopes, authorizeUrl, mode } = started;
        process.stderr.write(
          `${t.agent.mcpApproveOn(authorizationHost, serverHost, scopes)}\n\n${authorizeUrl}\n\n` +
            `${mode === "manual" ? t.agent.mcpPasteAddress() : t.agent.mcpWaiting()}\n`,
        );
        const answer = await finished(client, path, started, t);
        if (answer.status === "error") {
          const code = answer.error ?? "refused";
          throw new Error(t.agent.mcpErrors[code] ?? code);
        }
        process.stdout.write(
          opts.json === true
            ? `${JSON.stringify({ server: name, signedIn: true })}\n`
            : `${t.agent.mcpSignedIn(name, ref)}\n`,
        );
      });
    });

  forAgent(mcp.command("logout <server>").description(t.agent.mcpLogoutDesc)).action(
    async (name: string, opts: AgentMcpOpts) => {
      const { client, path, ref } = await connect(opts);
      const res = await asPerson(t, () =>
        client.request<{ signedOut: boolean }>("DELETE", `${path}/servers/${enc(name)}`),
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
