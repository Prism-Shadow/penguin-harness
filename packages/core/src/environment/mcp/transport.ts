/** Builds the SDK transport of a resolved MCP server: a confined child process, or HTTP. */
import {
  ProtocolErrorCode,
  SSEClientTransport,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import type { AuthProvider, JSONRPCMessage, Transport } from "@modelcontextprotocol/client";
import { StdioClientTransport, getDefaultEnvironment } from "@modelcontextprotocol/client/stdio";
import type { ConfinedSpawn, SpawnConfiner } from "../../interfaces/index.js";
import type { McpAuthChallenge, McpServerAuth } from "./auth.js";
import type { ResolvedMCPServer } from "./config.js";
import { MAX_MESSAGE_BYTES, challengeOf, serverFetch, tokenOf } from "./http-fetch.js";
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

export interface TransportOptions extends McpSpawnOptions {
  auth?: McpServerAuth;
  onChallenge?: (challenge: McpAuthChallenge) => void;
  onOversize?: (error: Error) => void;
}

export interface OpenedTransport {
  transport: Transport;
  /** What a stdio server last wrote on stderr. */
  stderrTail(): string;
}

/**
 * A stdio transport that is asked for its protocol revision in place. The SDK asks its own
 * class on a second process it starts and kills for that alone.
 */
class SingleProcessTransport extends StdioClientTransport {}

type SendOptions = Parameters<StreamableHTTPClientTransport["send"]>[1];

/**
 * Streamable HTTP that answers a tool call the server left without one. When the event stream of
 * a call ends early and can't be resumed, the SDK says so on the send alone, and the call would
 * wait for its own time limit.
 */
class AnsweringHttpTransport extends StreamableHTTPClientTransport {
  override send(message: JSONRPCMessage | JSONRPCMessage[], options?: SendOptions): Promise<void> {
    if (Array.isArray(message) || !("method" in message) || !("id" in message)) {
      return super.send(message, options);
    }
    const { id, method } = message;
    if (method !== "tools/call") return super.send(message, options);
    return super.send(message, {
      ...options,
      onRequestStreamEnd: () => {
        options?.onRequestStreamEnd?.();
        // Comes after the answer too, when there was one: nothing waits for this id then.
        this.onmessage?.({
          jsonrpc: "2.0",
          id,
          error: {
            code: ProtocolErrorCode.InternalError,
            message:
              "the server ended its answer to the call before the result. The call was not sent again: it may have taken effect.",
          },
        });
      },
    });
  }
}

export function createTransport(
  server: ResolvedMCPServer,
  options: TransportOptions,
): OpenedTransport {
  const target = server.transport;
  if (target.kind === "stdio") return createStdio(target, options);
  const { auth, onChallenge, onOversize } = options;
  const init = {
    fetch: serverFetch({
      url: target.url,
      ...(target.headers !== undefined ? { headers: target.headers } : {}),
      onChallenge: (challenge) => {
        onChallenge?.(challenge);
        if (challenge.status === 403) auth?.onInsufficientScope?.(challenge);
      },
      ...(onOversize !== undefined ? { onOversize } : {}),
    }),
    ...(auth !== undefined ? { authProvider: authProvider(auth) } : {}),
  };
  const url = new URL(target.url);
  return {
    transport:
      target.kind === "http"
        ? new AnsweringHttpTransport(url, init)
        : new SSEClientTransport(url, init),
    stderrTail: () => "",
  };
}

/** The host's credentials as the SDK asks for them: never its full OAuth provider, which may start a sign-in of its own. */
function authProvider(auth: McpServerAuth): AuthProvider {
  return {
    token: () => auth.token(),
    onUnauthorized: ({ response }) =>
      auth.onUnauthorized(challengeOf(response) ?? { status: 401 }, tokenOf(response)),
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
  const transport = new SingleProcessTransport({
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
    maxBufferSize: MAX_MESSAGE_BYTES,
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
