/**
 * `penguin server` / `penguin web` — starts the Web service.
 *
 *   penguin server [--port <port>] [--host <host>]
 *   penguin server reset-admin-password        (subcommand, see reset-password.ts)
 *   penguin web [--port <port>] [--host <host>] [--no-open] [--app <project>/<agent>/<workbench>[/<tab>]]
 *
 * Both are entry points into the same service process: after setting PORT / HOST, it
 * dynamically imports `@prismshadow/penguin-server` (whose entry point handles dotenv
 * loading and graceful shutdown on its own), so the two never listen on separate ports
 * in parallel. Port/host priority: command-line option > existing environment variable
 * (including .env) > default 7364 / 127.0.0.1. `penguin web` additionally polls until the
 * service is ready, prints the URL, and opens a browser per-platform (`--no-open`
 * disables this). Before the import, PENGUIN_CLI_ENTRY is exported (when node can re-run
 * this entry) so the server's admin self-update endpoint can invoke `penguin update`.
 *
 * Supervision: when plain node can re-run this entry, the service runs as a CHILD process
 * (`node <entry> server …`, marked PENGUIN_SERVE_CHILD=1) and this process stays behind
 * as its supervisor — it forwards the terminal's signals, exits with the child's code, and
 * relaunches the child when it exits with core's SERVER_RESTART_EXIT_CODE. That exit is
 * what the Web App's "restart to update" asks for once `penguin update` has replaced the
 * install: the relaunch re-resolves the same entry path, which now holds the new release.
 * The child is told a supervisor is there (PENGUIN_SUPERVISED=1); a dev run through tsx
 * cannot be re-spawned by node and runs in-process as before, where the server reports
 * that a restart must be done by hand.
 * Docs: /docs/cli § "penguin server / penguin web".
 */
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import {
  DEFAULT_SERVER_PORT,
  SERVER_RESTART_EXIT_CODE,
  resolveRoot,
} from "@prismshadow/penguin-core/runtime-env";
import {
  autoStartEntry,
  prepareKitPreview,
  STARTING_TEXT,
  STARTING_WAIT_MS,
} from "@prismshadow/penguin-server/cli";
import { isRootOwned, liveServerLock } from "@prismshadow/penguin-server/lock";
import type { Command } from "commander";
import type { CliMessages, WebProbeFailureKind } from "../messages/index.js";
import { Bind, Component } from "@prismshadow/penguin-core/plugin";
import type { CliCommandCode, CliCommandProgram } from "@prismshadow/penguin-core/cli";
import { registerResetPasswordCommand } from "./reset-password.js";

/** Why the readiness poll gave up: failure class plus a one-line diagnostic from the last probe. */

/** The node the host located for a key, typed with this package's commander. */
const node = (command: CliCommandProgram): Command => command as Command;
export interface ReadinessFailure {
  kind: WebProbeFailureKind;
  detail: string;
}

/** Result of `waitForReady`: ready, or timed out with the retained last probe failure. */
export type ReadinessResult = { ready: true } | { ready: false; failure: ReadinessFailure };

/** Default service port — core's DEFAULT_SERVER_PORT (7364), the single source of truth. */
export const DEFAULT_PORT = DEFAULT_SERVER_PORT;
/** Default service listen host. */
export const DEFAULT_HOST = "127.0.0.1";

/**
 * Resolves the listen port: command-line option takes priority, then the PORT
 * environment variable, defaulting to 7364; throws if not an integer or out of the
 * 0-65535 range. Exported for unit tests.
 */
export function resolvePort(option: string | undefined, env: string | undefined): number {
  const raw = option ?? env;
  if (raw === undefined || raw === "") return DEFAULT_PORT;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid port "${raw}". Use an integer between 0 and 65535.`);
  }
  return port;
}

/**
 * Picks the command to open a browser per-platform. On win32, `start` treats the first
 * quoted argument as the window title, so an extra empty title placeholder is passed.
 * Exported for unit tests.
 */
export function browserCommand(platform: string, url: string): { command: string; args: string[] } {
  if (platform === "darwin") return { command: "open", args: [url] };
  if (platform === "win32") return { command: "cmd", args: ["/c", "start", "", url] };
  return { command: "xdg-open", args: [url] };
}

/** URL used for the readiness probe and browser access: when listening on a wildcard address (0.0.0.0 / ::), access via 127.0.0.1 instead. Exported for unit tests. */
export function browserUrl(host: string, port: number): string {
  const target = host === "0.0.0.0" || host === "::" ? "127.0.0.1" : host;
  return `http://${target}:${port}/`;
}

/**
 * `--app <project>/<agent>/<workbench>[/<tab>]` → the path of that workbench page as the whole
 * app (the Web App's /app route: no sidebar, no chat; the command palette is the way out).
 * A workbench contributes its tabs, so a fourth segment names one by its key; without it the
 * workbench's first tab opens. Three or four non-empty segments; anything else is a usage
 * error. Exported for unit tests.
 */
export function appPagePath(spec: string): string {
  const parts = spec.split("/");
  if ((parts.length !== 3 && parts.length !== 4) || parts.some((p) => p === "")) {
    throw new Error(
      `Invalid --app "${spec}". Expected <project>/<agent>/<workbench>[/<tab>], e.g. default_project/default_agent/todo.`,
    );
  }
  return `app/${parts.map(encodeURIComponent).join("/")}`;
}

/**
 * Prefer a reachable instance so `web` can open it and `server` can print its URL.
 * Failing that, check ownership before spawning a child. The server still claims
 * the root itself, including when several launchers reach a free root together.
 */
async function existingInstanceUrl(t: CliMessages): Promise<string | null> {
  const root = resolveRoot();
  const lock = await liveServerLock(root);
  if (lock !== null) return `http://localhost:${lock.port}/`;
  if (isRootOwned(root)) throw new Error(t.serve.rootBusy);
  return null;
}

/** Marks the service child a supervising `penguin server|web` spawned: it runs the server in-process. */
export const SERVE_CHILD_ENV = "PENGUIN_SERVE_CHILD";

/** What the supervisor does when its child exits (pure; exported for unit tests). */
export function supervisorDecision(
  exit: { code: number | null; signal: NodeJS.Signals | null },
  stopping: boolean,
): { action: "respawn" } | { action: "exit"; code: number } {
  // The restart code is the child's own request to be relaunched; a signal-terminated
  // child reports no code and is simply gone. Once the supervisor itself was told to stop,
  // nothing is relaunched, whatever the child's last word.
  if (!stopping && exit.code === SERVER_RESTART_EXIT_CODE) return { action: "respawn" };
  return { action: "exit", code: exit.code ?? (exit.signal !== null ? 1 : 0) };
}

/**
 * Node's own arguments for the service child: a young generation of at most 2 x 16 MB. Left to
 * itself V8 grows it to 2 x 64 MB while the server starts and keeps it for as long as the server
 * lives; the smaller one costs a streamed delta no more CPU. A size the user gave in NODE_OPTIONS
 * stands (an argument would win over it). Exported for unit tests.
 */
export function serviceNodeArgs(nodeOptions: string | undefined): string[] {
  return /--max[-_]semi[-_]space[-_]size/.test(nodeOptions ?? "")
    ? []
    : ["--max-semi-space-size=16"];
}

/**
 * Runs the service as a child of this process and keeps it running across restart
 * requests. Returns once the first child is spawned; the process then lives as long as
 * the child does (the handle keeps the event loop alive) and takes its exit code.
 */
function supervise(cliEntry: string, host: string, port: number, t: CliMessages): void {
  let stopping = false;
  let child: ChildProcess | null = null;
  const spawnChild = (): void => {
    child = spawn(
      process.execPath,
      [
        ...serviceNodeArgs(process.env.NODE_OPTIONS),
        cliEntry,
        "server",
        "--port",
        String(port),
        "--host",
        host,
      ],
      {
        stdio: "inherit",
        env: { ...process.env, [SERVE_CHILD_ENV]: "1", PENGUIN_SUPERVISED: "1" },
      },
    );
    child.on("exit", (code, signal) => {
      const decision = supervisorDecision({ code, signal }, stopping);
      if (decision.action === "respawn") {
        process.stdout.write(`${t.serve.restarting}\n`);
        spawnChild();
        return;
      }
      process.exitCode = decision.code;
    });
  };
  // A signal aimed at the supervisor alone (`kill <pid>`) must reach the service; one from
  // the terminal already reached both, and the child's shutdown is idempotent. Windows has
  // no signal to forward — the console delivers Ctrl+C to every process attached to it —
  // and kill() there is a hard TerminateProcess that would cut a shutdown short.
  if (process.platform !== "win32") {
    for (const signal of ["SIGINT", "SIGTERM"] as const) {
      process.on(signal, () => {
        stopping = true;
        child?.kill(signal);
      });
    }
  }
  spawnChild();
}

async function startServer(
  opts: { port?: string; host?: string; bootstrapStdin?: boolean },
  t: CliMessages,
): Promise<{ host: string; port: number }> {
  const port = resolvePort(opts.port, process.env.PORT);
  const host = opts.host ?? process.env.HOST ?? DEFAULT_HOST;
  process.env.PORT = String(port);
  process.env.HOST = host;
  // Tell the server which CLI entry script launched it: the admin self-update endpoint
  // (POST /api/version/update) re-runs `node <entry> update --yes`. Set before the import
  // so it is visible however the server captures its environment; when the server was not
  // started through the CLI (or the entry is not re-runnable by plain node, e.g. a tsx dev
  // run) the variable stays unset and the endpoint reports "unsupported".
  const cliEntry = autoStartEntry(process.argv[1]);
  if (cliEntry !== null) {
    process.env.PENGUIN_CLI_ENTRY = cliEntry;
  }
  // One-shot `--bootstrap-stdin` credentials live in memory only and cannot be replayed across
  // supervisor respawns, so run the server directly in-process when `--bootstrap-stdin` is set.
  if (cliEntry !== null && !opts.bootstrapStdin && process.env[SERVE_CHILD_ENV] !== "1") {
    supervise(cliEntry, host, port, t);
    return { host, port };
  }
  await import("@prismshadow/penguin-server");
  return { host, port };
}

function errorProperty(
  value: unknown,
  property: "cause" | "code" | "errors" | "message" | "name",
): unknown {
  if ((typeof value !== "object" && typeof value !== "function") || value === null) {
    return undefined;
  }
  return (value as Record<string, unknown>)[property];
}

/**
 * Turns Node/undici's nested `fetch failed` errors into a stable one-line diagnostic.
 * The useful code usually lives on `error.cause` rather than the top-level TypeError.
 * Exported for unit tests.
 */
export function describeReadinessFailure(error: unknown): ReadinessFailure {
  const chain: unknown[] = [];
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current !== undefined && current !== null && !seen.has(current)) {
    chain.push(current);
    seen.add(current);
    // Follow `cause` first; an AggregateError (e.g. localhost resolving to several
    // addresses, all refused) keeps the real connect errors in `errors` instead.
    const cause = errorProperty(current, "cause");
    if (cause !== undefined && cause !== null) {
      current = cause;
      continue;
    }
    const errors = errorProperty(current, "errors");
    current = Array.isArray(errors) ? errors[0] : undefined;
  }

  const code = chain
    .map((item) => errorProperty(item, "code"))
    .find((value): value is string => typeof value === "string" && value.length > 0);
  const selected = [...chain].reverse().find((item) => {
    const value = errorProperty(item, "message");
    // Skip empty messages: an AggregateError's own message is "" and would mask real text.
    return typeof value === "string" && value.length > 0;
  });
  const messageValue = selected === undefined ? undefined : errorProperty(selected, "message");
  const nameValue = selected === undefined ? undefined : errorProperty(selected, "name");
  const message =
    typeof messageValue === "string" && messageValue.length > 0
      ? messageValue
      : typeof error === "string"
        ? error
        : "Unknown readiness probe error";
  const name = typeof nameValue === "string" && nameValue !== "Error" ? nameValue : undefined;
  const detail =
    code !== undefined
      ? `${code}: ${message}`
      : name !== undefined
        ? `${name}: ${message}`
        : message;
  const signature = chain
    .flatMap((item) => [
      errorProperty(item, "code"),
      errorProperty(item, "name"),
      errorProperty(item, "message"),
    ])
    .filter((value): value is string => typeof value === "string")
    .join(" ")
    .toUpperCase();

  let kind: WebProbeFailureKind = "unknown";
  if (signature.includes("ECONNREFUSED")) kind = "refused";
  else if (
    signature.includes("ETIMEDOUT") ||
    signature.includes("TIMEOUT") ||
    signature.includes("ABORTERROR")
  ) {
    kind = "timeout";
  } else if (
    signature.includes("ECONNRESET") ||
    signature.includes("UND_ERR_SOCKET") ||
    signature.includes("EPIPE")
  ) {
    kind = "reset";
  } else if (signature.includes("EACCES") || signature.includes("EPERM")) {
    kind = "permission";
  } else if (signature.includes("ENOTFOUND") || signature.includes("EAI_AGAIN")) {
    kind = "dns";
  }

  return { kind, detail };
}

/** Polls the service root path until it responds (503 means unavailable); retains the last connection failure for diagnostics on timeout. Exported for unit tests. */
export async function waitForReady(
  url: string,
  timeoutMs = 15_000,
  intervalMs = 300,
): Promise<ReadinessResult> {
  const started = Date.now();
  let deadline = started + timeoutMs;
  let lastError: unknown;
  for (;;) {
    try {
      // Each probe is capped at 1s: if the port is held by a non-HTTP program, the
      // connection can succeed while the response hangs forever; without a timeout this
      // would block the whole polling loop (the deadline check below would never run).
      // `redirect: "manual"`: on a loopback bind the root path 302s to the canonical host
      // (127.0.0.1 is reserved for previews); the probe only needs to know the port answers,
      // so treat that 302 as ready rather than chasing it to a name that may resolve to ::1.
      const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(1000) });
      void res.body?.cancel();
      if (res.status !== 503) return { ready: true };
      lastError = new Error("HTTP 503");
      if (!res.headers.has("retry-after")) {
        return { ready: false, failure: describeReadinessFailure(lastError) };
      }
      deadline = Math.max(deadline, started + STARTING_WAIT_MS);
    } catch (error) {
      // The service isn't listening yet (or this probe timed out): retain the reason and keep polling.
      lastError = error;
    }
    if (Date.now() >= deadline) {
      return { ready: false, failure: describeReadinessFailure(lastError) };
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

/** Opens the browser: spawn detached with output ignored; any failure is silently swallowed (failing to open doesn't affect the running service). */
function openBrowser(url: string): void {
  const { command, args } = browserCommand(process.platform, url);
  try {
    const child = spawn(command, args, { detached: true, stdio: "ignore" });
    child.on("error", () => {});
    child.unref();
  } catch {
    // e.g. the browser command doesn't exist: ignore, the user can open it manually.
  }
}

/**
 * Fills in `penguin server`, on the node the host located by the command's key. Bare
 * `penguin server` starts the service (commander runs the action when no subcommand is
 * named); `status`, `stop` and `reset-admin-password` are commands of their own whose keys
 * sit under this one, and only dispatch on an exact name match.
 */
export function registerServerCommand(server: Command, t: CliMessages): void {
  server
    .option("--port <port>", t.serve.port)
    .option("--host <host>", t.serve.host)
    .option(
      "--bootstrap-stdin",
      "Read one-shot TLS 1.3 bootstrap credentials JSON from stdin and enforce pre-auth",
    )
    .action(async (opts: { port?: string; host?: string; bootstrapStdin?: boolean }) => {
      // Spawned server children (`SERVE_CHILD_ENV=1`) defer root-lock enforcement to
      // `@prismshadow/penguin-server` so IPC `already-running` reaches the parent launcher.
      if (process.env[SERVE_CHILD_ENV] !== "1") {
        const existing = await existingInstanceUrl(t);
        if (existing !== null) {
          process.stderr.write(t.serverAlreadyRunning(existing) + "\n");
          process.exitCode = 1;
          return;
        }
      }
      await startServer(opts, t);
    });
}

/** Fills in `penguin web`, on the node the host located by the command's key. */
export function registerWebCommand(web: Command, t: CliMessages): void {
  web
    .option("--port <port>", t.serve.port)
    .option("--host <host>", t.serve.host)
    .option("--no-open", t.serve.noOpen)
    .option("--app <spec>", t.serve.app)
    .action(async (opts: { port?: string; host?: string; open: boolean; app?: string }) => {
      // Resolved first so a malformed spec fails before anything starts.
      const page = opts.app === undefined ? "" : appPagePath(opts.app);
      const existing = await existingInstanceUrl(t);
      if (existing !== null) {
        process.stdout.write(t.webAlreadyRunning(existing) + "\n");
        // Nothing is printed when attaching to a server that is already up: a server with
        // no admin password yet prints a first-login LINK, and that link's token lives only
        // in the running server's memory — this terminal cannot reproduce it, and should
        // not. Its own console has it; restarting reissues it.
        if (opts.open) openBrowser(existing + page);
        return;
      }
      const { host, port } = await startServer(opts, t);
      const url = browserUrl(host, port);
      const readiness = await waitForReady(url);
      if (!readiness.ready) {
        process.stderr.write(
          `${t.webProbeFailed(url, readiness.failure.detail, readiness.failure.kind, port)}\n`,
        );
        return;
      }
      process.stdout.write(`${t.webReady(url + page)}\n`);
      if (opts.open) openBrowser(url + page);
    });
}

/** `penguin server`. */
@Component({
  contributes: {
    "CliCommandsModule.commands": [
      {
        id: "cli.server",
        key: "server",
        summary: {
          en: "Start the Web service (HTTP API and the built-in frontend, same process); subcommand reset-admin-password resets a forgotten admin password",
          zh: "启动 Web 服务（HTTP API 与内置前端，同一进程）；子命令 reset-admin-password 重置忘记的管理员密码",
        },
      },
    ],
  },
})
export class ServerCommand {
  @Bind("cli.server") command!: CliCommandCode<CliMessages>;
  setup() {
    this.command = {
      register: (command, ctx) => {
        registerServerCommand(node(command), ctx.messages);
      },
    };
  }
}

/** `penguin server reset-admin-password`. */
@Component({
  contributes: {
    "CliCommandsModule.commands": [
      {
        id: "cli.server.reset-admin-password",
        key: "server.reset-admin-password",
        summary: {
          en: "Reset the Web admin account so the next server start prints a new first-login link (the server must be stopped)",
          zh: "重置 Web 管理员账号，下次启动服务时会打印新的首次登录链接（须先停止服务）",
        },
      },
    ],
  },
})
export class ServerResetAdminPasswordCommand {
  @Bind("cli.server.reset-admin-password") command!: CliCommandCode<CliMessages>;
  setup() {
    this.command = {
      register: (command, ctx) => {
        registerResetPasswordCommand(node(command), ctx.messages);
      },
    };
  }
}

/** `penguin web`. */
@Component({
  contributes: {
    "CliCommandsModule.commands": [
      {
        id: "cli.web",
        key: "web",
        summary: {
          en: "Start the Web service and open the UI in a browser once it is ready",
          zh: "启动 Web 服务，就绪后用浏览器打开界面",
        },
      },
    ],
  },
})
export class WebCommand {
  @Bind("cli.web") command!: CliCommandCode<CliMessages>;
  setup() {
    this.command = {
      register: (command, ctx) => {
        registerWebCommand(node(command), ctx.messages);
      },
    };
  }
}

@Component({
  contributes: {
    "CliCommandsModule.commands": [
      {
        id: "cli.kit",
        key: "kit",
        summary: { en: "Develop Workbenches", zh: "开发工作台" },
      },
      {
        id: "cli.kit.run",
        key: "kit.run",
        summary: {
          en: "Build and run a trusted Workbench directory with separate development data",
          zh: "编译并运行可信工作台目录，开发稿与已安装应用分开保存",
        },
      },
    ],
  },
})
export class KitRunCommand {
  @Bind("cli.kit") kit!: CliCommandCode<CliMessages>;
  @Bind("cli.kit.run") run!: CliCommandCode<CliMessages>;
  setup() {
    this.kit = { register: () => {} };
    this.run = {
      register: (command, ctx) => {
        node(command)
          .argument("<directory>")
          .option("--no-open", ctx.messages.serve.noOpen)
          .action(async (directory: string, opts: { open: boolean }) => {
            const url = await runKit(directory);
            console.log(url);
            if (opts.open) openBrowser(url);
          });
      },
    };
  }
}

async function runKit(directory: string): Promise<string> {
  const preview = await prepareKitPreview(directory, resolveRoot());
  if (!preview.compiler) return preview.open();
  const { buildWorkbench } = await import("@prismshadow/penguin-library-toolchain/workbench");
  if (!buildWorkbench(preview.compiler, preview.dir, { outputRoot: preview.build })) {
    throw Error('Expected a Workbench with main set to "./dist/index.js"');
  }
  return preview.open();
}
