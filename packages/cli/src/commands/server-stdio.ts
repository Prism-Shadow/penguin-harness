/**
 * `penguin server stdio` — MCP over stdio (JSON-RPC 2.0 / NDJSON) lifecycle control plane.
 *
 * Uses `@modelcontextprotocol/server` (`McpServer` + `StdioServerTransport`) so remote hubs
 * and local controllers share a standard, extensible stdio protocol (capability negotiation,
 * Zod input/output schemas, structured outputs, cancellation) without custom wire framing.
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
import { autoStartEntry as cliEntryFor, resolveRootOption } from "@prismshadow/penguin-server/cli";
import { readMachineStatus } from "@prismshadow/penguin-server/machine-status";
import { DEFAULT_HOST, DEFAULT_PORT, SERVE_CHILD_ENV } from "./serve.js";
import { stopServer } from "./server-stop.js";

const BIND_TIMEOUT_MS = 30_000;
const LOG_TAIL_BYTES = 4096;

const node = (command: CliCommandProgram): Command => command as Command;

const BootstrapInputSchema = z.object({
  keyPem: z.string().min(1),
  certPem: z.string().min(1),
  token: z.string().regex(/^[\x21-\x7e]{32,}$/, "token must be >= 32 printable ASCII chars"),
  allowedHosts: z.array(z.string().min(1)).min(1).optional(),
});

export type BootstrapInput = z.infer<typeof BootstrapInputSchema>;

const StartResultSchema = z.object({
  ok: z.boolean(),
  pid: z.number().optional(),
  port: z.number().optional(),
  tls: z.boolean().optional(),
  error: z.string().optional(),
  detail: z.string().optional(),
});

const StatusResultSchema = z.object({
  running: z.boolean(),
  port: z.number().nullable(),
  pid: z.number().nullable(),
  machineId: z.string().nullable(),
});

const StopResultSchema = z.object({
  ok: z.boolean(),
  pid: z.number().optional(),
  detail: z.string().optional(),
});

export type StartDetachedResult = z.infer<typeof StartResultSchema>;

export interface StartDetachedOptions {
  root: string;
  host: string;
  port: number;
  bootstrap?: BootstrapInput;
  machine?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface ServerStdioDeps {
  defaultRoot: string;
  startDetached?: (opts: StartDetachedOptions) => Promise<StartDetachedResult>;
  readStatus?: (root: string) => ReturnType<typeof readMachineStatus>;
  stop?: (root: string) => ReturnType<typeof stopServer>;
}

const ParentIpcMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("bound"), pid: z.number(), port: z.number(), tls: z.boolean() }),
  z.object({
    type: z.literal("already-running"),
    owner: z.object({ pid: z.number(), port: z.number() }).nullable(),
  }),
]);

function readLogTail(logPath: string): string {
  let fd: number | undefined;
  try {
    const size = fs.statSync(logPath).size;
    if (size === 0) return "";
    const length = Math.min(size, LOG_TAIL_BYTES);
    const buf = Buffer.alloc(length);
    fd = fs.openSync(logPath, "r");
    fs.readSync(fd, buf, 0, length, size - length);
    return buf.toString("utf8").trim().split(/\r?\n/).slice(-20).join("\n");
  } catch {
    return "";
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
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
  return { args: [serverEntry, ...bootstrapFlag], extraEnv: {} };
}

/**
 * Spawns a detached server child with logs directed to `<root>/logs/server.log`, optional one-shot
 * bootstrap JSON piped into `child.stdin`, and waits on Node IPC for `bound` or `already-running`.
 */
export async function startDetachedServer(
  opts: StartDetachedOptions,
): Promise<StartDetachedResult> {
  const { args, extraEnv } = resolveLaunchSpec(opts);
  const logsDir = path.join(opts.root, "logs");
  fs.mkdirSync(logsDir, { recursive: true });
  const logPath = path.join(logsDir, "server.log");
  const logFd = fs.openSync(logPath, "a", 0o600);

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
      try {
        if (child.connected) child.disconnect();
      } catch {
        // Child already disconnected its IPC side.
      }
      child.unref();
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
      if (code === 3) {
        finish({
          ok: false,
          error: "already_running",
          detail: "Another server already owns this data root.",
        });
        return;
      }
      const tail = readLogTail(logPath);
      finish({
        ok: false,
        error: "exited",
        detail:
          tail !== ""
            ? tail
            : `Server exited before binding (code=${code ?? "null"}, signal=${signal ?? "null"}).`,
      });
    };

    const onError = (err: Error) =>
      finish({ ok: false, error: "spawn_failed", detail: err.message });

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

function toolJson<T extends Record<string, unknown>>(payload: T, isError = false) {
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
      outputSchema: StartResultSchema,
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
      inputSchema: z.object({ root: z.string().min(1).optional() }),
      outputSchema: StatusResultSchema,
      annotations: { readOnlyHint: true },
    },
    async (args) => {
      const s = await status(args.root ?? deps.defaultRoot);
      return toolJson({
        running: s.running,
        port: s.port,
        pid: s.pid,
        machineId: s.machineId,
      });
    },
  );

  mcp.registerTool(
    "server_stop",
    {
      description: "Gracefully stop the server owning this data root.",
      inputSchema: z.object({ root: z.string().min(1).optional() }),
      outputSchema: StopResultSchema,
    },
    async (args) => {
      const result = await stop(args.root ?? deps.defaultRoot);
      return toolJson(
        {
          ok: result.ok,
          ...(result.pid !== undefined ? { pid: result.pid } : {}),
          ...(result.detail !== undefined ? { detail: result.detail } : {}),
        },
        !result.ok,
      );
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
