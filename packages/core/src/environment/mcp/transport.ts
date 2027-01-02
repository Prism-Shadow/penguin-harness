/** Builds the SDK transport of a resolved MCP server: a confined child process, or HTTP. */
import { SSEClientTransport, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { FetchLike, Transport } from "@modelcontextprotocol/client";
import { StdioClientTransport, getDefaultEnvironment } from "@modelcontextprotocol/client/stdio";
import type { ConfinedSpawn, SpawnConfiner } from "../../interfaces/index.js";
import { userAgent } from "../../internal/version.js";
import type { McpServerAuth } from "./auth.js";
import type { ResolvedMCPServer } from "./config.js";
import { describeError } from "./redaction.js";

/** Rolling stderr tail kept per stdio server for connect-failure diagnostics (chars). */
const STDERR_TAIL_LIMIT = 2048;

/** Where a stdio server is started, and through what. */
export interface McpSpawnOptions {
  /** Session Workspace: the default working directory for stdio server processes. */
  workspaceDir?: string;
  /**
   * The Session's sandbox (see {@link EnvironmentConfig.confineSpawn}): a stdio server is a
   * process the harness starts for the Session, so its argv goes through the same confiner
   * a command's does, re-read at every start. A confiner that cannot enforce the policy
   * fails that server's connect — reported like any other connect failure — and the server
   * never starts unconfined. Absent, or a getter returning null = servers start unconfined.
   */
  confineSpawn?: () => SpawnConfiner | null;
  /** The Session's scratchpad, the confiner's scope beside the Workspace. */
  scratchpadDir?: string;
}

export interface OpenedTransport {
  transport: Transport;
  /** What a stdio server last wrote on stderr. */
  stderrTail(): string;
}

/** The bearer token of the request each response answers: parallel requests may carry different ones. */
const sentTokens = new WeakMap<Response, string>();

/**
 * Wraps global fetch to add the configured headers to every request (stream GET and POSTs
 * alike), with PenguinHarness's User-Agent among them unless the entry configures its own. The
 * SDK sends requests to the server's own origin only, redirects included.
 */
function fetchWithHeaders(headers: Record<string, string> | undefined): FetchLike {
  return async (url, init) => {
    const merged = new Headers(init?.headers);
    for (const [key, value] of Object.entries(headers ?? {})) {
      if (!merged.has(key)) merged.set(key, value);
    }
    if (!merged.has("user-agent")) merged.set("user-agent", userAgent());
    const response = await fetch(url, { ...init, headers: merged });
    const token = /^Bearer (.+)$/.exec(merged.get("authorization") ?? "")?.[1];
    if (token !== undefined) sentTokens.set(response, token);
    return response;
  };
}

export function createTransport(
  server: ResolvedMCPServer,
  options: McpSpawnOptions,
  auth: McpServerAuth | null,
): OpenedTransport {
  const target = server.transport;
  if (target.kind === "stdio") return createStdio(target, options);
  const Remote = target.kind === "http" ? StreamableHTTPClientTransport : SSEClientTransport;
  return {
    transport: new Remote(new URL(target.url), {
      fetch: fetchWithHeaders(target.headers),
      // Never the SDK's full OAuth provider: that one may start a sign-in of its own.
      ...(auth !== null
        ? {
            authProvider: {
              token: () => auth.token(),
              onUnauthorized: ({ response }) => auth.onUnauthorized(sentTokens.get(response)),
            },
          }
        : {}),
    }),
    stderrTail: () => "",
  };
}

function createStdio(
  target: Extract<ResolvedMCPServer["transport"], { kind: "stdio" }>,
  options: McpSpawnOptions,
): OpenedTransport {
  const cwd = target.cwd ?? options.workspaceDir;
  // The server's argv under the Session's sandbox, exactly as a command's: confined
  // before anything starts, so a policy nothing can enforce is this server's connect
  // failure and not a server running outside the sandbox.
  const confined = confine([target.command, ...target.args], cwd, options);
  const [command, ...args] = confined.argv;
  if (command === undefined) throw new Error("sandbox: the confiner returned an empty argv");
  const transport = new StdioClientTransport({
    command,
    args,
    // Safe inherited defaults plus the entry's own env — and nothing else: the Agent
    // vault is deliberately NOT injected into MCP server processes (unlike command
    // subprocesses); a variable a server needs must be listed in the entry's env, where
    // a `${KEY}` reference names the vault value it takes (filled in by the resolver).
    // The SDK defaults are an allowlist (HOME/PATH/SHELL-class names only), so the
    // harness's own configuration — every PENGUIN_* variable, PORT/HOST and the rest —
    // never reaches a server: the same outcome the command-session strip enforces,
    // by the opposite mechanism. Widening this base (e.g. to process.env) would undo
    // that; the "harness variables never reach a stdio server" test pins it. A
    // sandbox runner's own entries lie over the result.
    env: { ...getDefaultEnvironment(), ...target.env, ...confined.env },
    ...(cwd !== undefined ? { cwd } : {}),
    stderr: "pipe",
  });
  // The tail makes spawn/startup failures diagnosable ("command not found", stack
  // traces); after a successful connect it keeps draining into the ring, never printed.
  let tail = "";
  transport.stderr?.on("data", (chunk: unknown) => {
    tail = (tail + String(chunk)).slice(-STDERR_TAIL_LIMIT);
  });
  return { transport, stderrTail: () => tail.trim() };
}

/**
 * The argv a stdio server is started with under the Session's sandbox: the confiner's
 * answer, with the server's working directory as `cwd` and the Session's Workspace and
 * scratchpad as scope; the argv itself when the Session has no confiner. A throw is the
 * server's connect failure.
 */
function confine(
  argv: readonly string[],
  cwd: string | undefined,
  { confineSpawn, workspaceDir, scratchpadDir }: McpSpawnOptions,
): ConfinedSpawn {
  const confiner = confineSpawn?.() ?? null;
  if (confiner === null) return { argv };
  try {
    return confiner(argv, {
      cwd: cwd ?? process.cwd(),
      workspaceDir: workspaceDir ?? cwd ?? process.cwd(),
      ...(scratchpadDir !== undefined ? { scratchpadDir } : {}),
    });
  } catch (err) {
    throw new Error(`sandbox: ${describeError(err)}`);
  }
}
