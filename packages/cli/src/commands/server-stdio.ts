/**
 * `penguin server stdio` — MCP over stdio (JSON-RPC 2.0 / NDJSON) lifecycle control plane.
 *
 * Uses `@modelcontextprotocol/server` (`McpServer` + `StdioServerTransport`) so remote hubs
 * and local controllers share a standard, extensible stdio protocol (capability negotiation,
 * Zod schemas, structured outputs, cancellation) without inventing custom framing.
 *
 * Tools:
 * - `server_start`: spawns a detached server child whose stdout/stderr go to `<root>/server.log`,
 *   optionally streams one-shot TLS 1.3 bootstrap credentials over an anonymous stdin pipe (zero
 *   disk/argv/env leaks), and resolves the instant the child reports `bound` over Node IPC
 *   (before `bootProduct` loads SQLite/HMR/plugins — zero polling).
 * - `server_status`: returns the data root's live server state and machine id.
 * - `server_stop`: gracefully stops the server owning the data root.
 */
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import type { Command } from "commander";
import { z } from "zod";
import { Bind, Component } from "@prismshadow/penguin-core/kernel";
import type { CliCommandCode, CliCommandProgram } from "@prismshadow/penguin-core/cli";
import type { Messages } from "@prismshadow/penguin-server/cli";
import { resolveRootOption } from "@prismshadow/penguin-server/cli";
import { liveServerLock } from "@prismshadow/penguin-server/lock";
import { readMachineStatus } from "@prismshadow/penguin-server/machine-status";
import { DEFAULT_HOST, DEFAULT_PORT, SERVE_CHILD_ENV, cliEntryFor } from "./serve.js";
import { stopServer } from "./server-stop.js";

const BIND_TIMEOUT_MS = 30_000;

const node = (command: CliCommandProgram): Command => command as Command;

const BootstrapInputSchema = z.object({
  keyPem: z.string().min(1),
  certPem: z.string().min(1),
  token: z.string().min(1),
  allowedHosts: z.array(z.string().min(1)).optional(),
});

export type BootstrapInput = z.infer<typeof BootstrapInputSchema>;

export interface StartDetachedOptions {
  root: string;
  host: string;
  port: number;
  bootstrap?: BootstrapInput;
  machine?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export type StartDetachedResult =
  | { ok: true; pid: number; port: number; tls: boolean; alreadyRunning?: boolean }
  | { ok: false; error: string; detail: string; pid?: number; port?: number };

export interface ServerStdioDeps {
  defaultRoot: string;
  startDetached?: (opts: StartDetachedOptions) => Promise<StartDetachedResult>;
  readStatus?: (root: string) => ReturnType<typeof readMachineStatus>;
  stop?: (root: string) => ReturnType<typeof stopServer>;
}

const ParentIpcMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("bound"),
    pid: z.number(),
    port: z.number(),
    tls: z.boolean(),
  }),
  z.object({
    type: z.literal("already-running"),
    owner: z.object({ pid: z.number(), port: z.number() }).nullable(),
  }),
]);

function readLogTail(logPath: string, maxLines = 20): string {
  try {
    const content = fs.readFileSync(logPath, "utf8").trim();
    if (content === "") return "";
    return content.split(/\r?\n/).slice(-maxLines).join("\n");
  } catch {
    return "";
  }
}

function resolveLaunchSpec(opts: Pick<StartDetachedOptions, "host" | "port" | "bootstrap">): {
  args: string[];
  extraEnv: Record<string, string>;
} {
  const cliEntry = cliEntryFor(process.argv[1]);
  const bootstrapFlag = opts.bootstrap !== undefined ? ["--bootstrap-stdin"] : [];
  if (cliEntry !== null) {
    return {
      args: [
        cliEntry,
        "server",
        "--host",
        opts.host,
        "--port",
        String(opts.port),
        ...bootstrapFlag,
      ],
      extraEnv: { PENGUIN_CLI_ENTRY: cliEntry },
    };
  }
  const serverEntry = fileURLToPath(import.meta.resolve("@prismshadow/penguin-server"));
  return {
    args: [serverEntry, ...bootstrapFlag],
    extraEnv: {},
  };
}

/**
 * Spawns a detached server child with logs directed to `<root>/server.log`, optional one-shot
 * bootstrap JSON piped into `child.stdin`, and waits on Node IPC for `bound` (zero polling).
 */
export async function startDetachedServer(
  opts: StartDetachedOptions,
): Promise<StartDetachedResult> {
  const existing = await liveServerLock(opts.root);
  if (existing !== null) {
    if (opts.bootstrap !== undefined) {
      return {
        ok: false,
        error: "already_running",
        pid: existing.pid,
        port: existing.port,
        detail: `Server is already running on port ${existing.port} (pid ${existing.pid}); cannot apply new bootstrap credentials.`,
      };
    }
    return {
      ok: true,
      alreadyRunning: true,
      pid: existing.pid,
      port: existing.port,
      tls: false,
    };
  }

  fs.mkdirSync(opts.root, { recursive: true });
  const logPath = path.join(opts.root, "server.log");
  const logFd = fs.openSync(logPath, "a");
  const { args, extraEnv } = resolveLaunchSpec(opts);

  let child: ChildProcess;
  try {
    child = spawn(process.execPath, args, {
      detached: true,
      stdio: [opts.bootstrap !== undefined ? "pipe" : "ignore", logFd, logFd, "ipc"],
      env: {
        ...process.env,
        ...extraEnv,
        PENGUIN_HOME: opts.root,
        HOST: opts.host,
        PORT: String(opts.port),
        [SERVE_CHILD_ENV]: "1",
        ...(opts.machine ? { PENGUIN_MACHINE: "1" } : {}),
      },
    });
  } finally {
    fs.closeSync(logFd);
  }

  if (opts.bootstrap !== undefined && child.stdin !== null) {
    child.stdin.on("error", () => {});
    child.stdin.end(JSON.stringify(opts.bootstrap));
  }

  const timeoutMs = opts.timeoutMs ?? BIND_TIMEOUT_MS;
  return await new Promise<StartDetachedResult>((resolve) => {
    let settled = false;
    const finish = (result: StartDetachedResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.off("message", onMessage);
      child.off("exit", onExit);
      child.off("error", onError);
      opts.signal?.removeEventListener("abort", onAbort);
      if (result.ok) {
        try {
          if (child.connected) child.disconnect();
        } catch {
          // Child already disconnected its IPC side.
        }
        child.unref();
      }
      resolve(result);
    };

    const onMessage = (raw: unknown) => {
      const parsed = ParentIpcMessageSchema.safeParse(raw);
      if (!parsed.success) return;
      const msg = parsed.data;
      if (msg.type === "bound") {
        finish({ ok: true, pid: msg.pid, port: msg.port, tls: msg.tls });
        return;
      }
      finish({
        ok: false,
        error: "already_running",
        ...(msg.owner !== null ? { pid: msg.owner.pid, port: msg.owner.port } : {}),
        detail:
          msg.owner !== null
            ? `Server is already running on port ${msg.owner.port} (pid ${msg.owner.pid}).`
            : "Another server already owns this data root.",
      });
    };

    const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
      const tail = readLogTail(logPath);
      const why =
        tail !== ""
          ? tail
          : `Server exited before binding (code=${code ?? "null"}, signal=${signal ?? "null"}).`;
      finish({ ok: false, error: "exited", detail: why });
    };

    const onError = (err: Error) => {
      finish({ ok: false, error: "spawn_failed", detail: err.message });
    };

    const onAbort = () => {
      child.kill("SIGTERM");
      finish({ ok: false, error: "aborted", detail: "Server start cancelled by client." });
    };

    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      const tail = readLogTail(logPath);
      finish({
        ok: false,
        error: "timeout",
        detail: tail !== "" ? tail : `Server did not bind within ${timeoutMs}ms.`,
      });
    }, timeoutMs);
    timer.unref();

    child.on("message", onMessage);
    child.on("exit", onExit);
    child.on("error", onError);
    if (opts.signal !== undefined) {
      if (opts.signal.aborted) {
        onAbort();
        return;
      }
      opts.signal.addEventListener("abort", onAbort, { once: true });
    }
  });
}

function toolJson(payload: Record<string, unknown>, isError = false) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload) }],
    structuredContent: payload,
    ...(isError ? { isError: true } : {}),
  };
}

/** Builds the MCP server exposing lifecycle tools over stdio. */
export function createServerStdioMcp(deps: ServerStdioDeps): McpServer {
  const start = deps.startDetached ?? startDetachedServer;
  const status =
    deps.readStatus ??
    ((root: string) =>
      readMachineStatus(root, process.env.PENGUIN_WEB_DB ?? path.join(root, "web.db")));
  const stop = deps.stop ?? stopServer;

  const mcp = new McpServer({ name: "penguin-server-stdio", version: "1.0.0" });

  mcp.registerTool(
    "server_start",
    {
      description:
        "Start a detached Penguin server with optional one-shot TLS 1.3 bootstrap credentials and return as soon as the listener binds.",
      inputSchema: z.object({
        host: z.string().min(1).optional(),
        port: z.number().int().min(0).max(65535).optional(),
        root: z.string().min(1).optional(),
        machine: z.boolean().optional(),
        bootstrap: BootstrapInputSchema.optional(),
      }),
    },
    async (args, extra) => {
      const result = await start({
        root: args.root ?? deps.defaultRoot,
        host: args.host ?? DEFAULT_HOST,
        port: args.port ?? DEFAULT_PORT,
        ...(args.machine !== undefined ? { machine: args.machine } : {}),
        ...(args.bootstrap !== undefined ? { bootstrap: args.bootstrap } : {}),
        ...(extra.mcpReq.signal !== undefined ? { signal: extra.mcpReq.signal } : {}),
      });
      return toolJson(result, !result.ok);
    },
  );

  mcp.registerTool(
    "server_status",
    {
      description: "Read this data root's live server state and machine id.",
      inputSchema: z.object({
        root: z.string().min(1).optional(),
      }),
      annotations: { readOnlyHint: true },
    },
    async (args) => {
      const state = await status(args.root ?? deps.defaultRoot);
      return toolJson(state as unknown as Record<string, unknown>);
    },
  );

  mcp.registerTool(
    "server_stop",
    {
      description: "Gracefully stop the server owning this data root.",
      inputSchema: z.object({
        root: z.string().min(1).optional(),
      }),
    },
    async (args) => {
      const result = await stop(args.root ?? deps.defaultRoot);
      return toolJson(result as unknown as Record<string, unknown>, !result.ok);
    },
  );

  return mcp;
}

export function registerServerStdioCommand(stdio: Command, t: Messages): void {
  stdio.option("--root <dir>", t.common.root).action(async (opts: { root?: string }) => {
    const mcp = createServerStdioMcp({ defaultRoot: resolveRootOption(opts.root) });
    const transport = new StdioServerTransport(process.stdin, process.stdout, {
      maxBufferSize: 512 * 1024,
    });
    await new Promise<void>((resolve, reject) => {
      transport.onclose = () => resolve();
      mcp.connect(transport).catch(reject);
    });
  });
}

/** `penguin server stdio`. */
@Component({
  contributes: {
    "CliCommandsModule.commands": [
      {
        id: "cli.server.stdio",
        key: "server.stdio",
        summary: {
          en: "Serve server lifecycle tools (start/status/stop with TLS bootstrap) via MCP over stdio",
          zh: "通过 MCP over stdio 提供服务生命周期工具（含 TLS 引导快速启动、状态与停止）",
        },
      },
    ],
  },
})
export class ServerStdioCommand {
  @Bind("cli.server.stdio") command!: CliCommandCode<Messages>;
  setup() {
    this.command = {
      register: (command, ctx) => {
        registerServerStdioCommand(node(command), ctx.messages);
      },
    };
  }
}
