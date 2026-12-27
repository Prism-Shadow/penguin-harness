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
import { constants, copyFileSync, cpSync, rmSync } from "node:fs";
import { mkdir, mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import {
  DEFAULT_SERVER_PORT,
  SERVER_RESTART_EXIT_CODE,
  resolveRoot,
} from "@prismshadow/penguin-core/runtime-env";
import {
  autoStartEntry,
  loadWorkbenchCompiler,
  openWorkbench,
  STARTING_TEXT,
  STARTING_WAIT_MS,
} from "@prismshadow/penguin-server/cli";
import { liveServerLock } from "@prismshadow/penguin-server/lock";
import type { Command } from "commander";
import type { CliMessages, WebProbeFailureKind } from "../messages/index.js";
import { Bind, Component } from "@prismshadow/penguin-core/kernel";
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

/** Re-exported from `@prismshadow/penguin-library-cli/connection` so server and CLI share one entry rule. */
export { autoStartEntry as cliEntryFor };

/**
 * Sets PORT / HOST then starts the service: the server entry point only reads
 * process.env, and its dotenv loading never overrides existing environment variables,
 * so the values written here are the ones that take effect (options take priority over
 * .env and any pre-existing env vars).
 */
/**
 * Pre-start lock check: the App URL of a live server already owning the data root this
 * process would use (same resolution as the server: PENGUIN_HOME or the default root),
 * or null. The server itself re-checks on startup (the in-process backstop); checking
 * here keeps the friendly path — `penguin server` refuses with the URL, `penguin web`
 * simply opens the existing instance. Locks live per data root, so a second server on a
 * DIFFERENT root is untouched. See @prismshadow/penguin-server/lock.
 */
async function existingInstanceUrl(): Promise<string | null> {
  const lock = await liveServerLock(resolveRoot());
  return lock === null ? null : `http://localhost:${lock.port}/`;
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
 * Runs the service as a child of this process and keeps it running across restart
 * requests. Returns once the first child is spawned; the process then lives as long as
 * the child does (the handle keeps the event loop alive) and takes its exit code.
 */
function supervise(
  cliEntry: string,
  host: string,
  port: number,
  t: CliMessages,
  onExit?: (code: number) => void,
): void {
  let stopping = false;
  let child: ChildProcess | null = null;
  const spawnChild = (): void => {
    child = spawn(process.execPath, [cliEntry, "server", "--port", String(port), "--host", host], {
      stdio: "inherit",
      env: { ...process.env, [SERVE_CHILD_ENV]: "1", PENGUIN_SUPERVISED: "1" },
    });
    child.on("exit", (code, signal) => {
      const decision = supervisorDecision({ code, signal }, stopping);
      if (decision.action === "respawn") {
        process.stdout.write(`${t.serve.restarting}\n`);
        spawnChild();
        return;
      }
      // Exit 3 means another server won the root lock; when `penguin web` is probing (`onExit`
      // supplied), let `awaitWebReady` decide the final exit code so a late exit-3 callback cannot
      // overwrite `0` after attaching to the winning server.
      if (decision.code !== 3 || onExit === undefined) {
        process.exitCode = decision.code;
      }
      if (decision.code !== 3) onExit?.(decision.code);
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
  opts: { port?: string; host?: string },
  t: CliMessages,
): Promise<{ host: string; port: number; exitSignal?: AbortSignal }> {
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
  // The same re-runnable entry is what makes supervision possible: the child is exactly
  // this command again, marked as the child so it does not supervise in turn.
  if (cliEntry !== null && process.env[SERVE_CHILD_ENV] !== "1") {
    const exit = new AbortController();
    supervise(cliEntry, host, port, t, (code) => {
      exit.abort(new Error(`Server process exited with code ${code}`));
    });
    return { host, port, exitSignal: exit.signal };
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

/** Prefix of `noPlatformResponse()` (the server's hmr/starting.ts): a 503 that will not end by itself. */
const NO_PLATFORM_TEXT = "penguin-server has no running platform";

/** Options controlling how `waitForReady` handles a server answering the starting 503. */
export interface WaitForReadyOptions {
  /** Total budget while the listener keeps answering the starting 503. Defaults to `timeoutMs`. */
  startingTimeoutMs?: number;
  /** Called once when the first starting 503 response is observed. */
  onStarting?: () => void;
  /** Aborts polling immediately (for example, when the supervised child exits permanently). */
  signal?: AbortSignal;
}

/**
 * Polls the service root path until it answers something other than the entry's starting 503
 * (any other HTTP response counts as ready except `noPlatformResponse()`, which fails at once).
 * Retains the last probe failure for diagnostics on timeout. Exported for unit tests.
 */
export async function waitForReady(
  url: string,
  timeoutMs = 15_000,
  intervalMs = 300,
  opts?: WaitForReadyOptions,
): Promise<ReadinessResult> {
  let errorDeadline = Date.now() + timeoutMs;
  const startingDeadline = Date.now() + (opts?.startingTimeoutMs ?? timeoutMs);
  let announcedStarting = false;
  let lastError: unknown;
  const signal = opts?.signal;
  for (;;) {
    if (signal?.aborted) {
      return { ready: false, failure: describeReadinessFailure(signal.reason ?? lastError) };
    }
    try {
      // Each probe is capped at 1s: if the port is held by a non-HTTP program, the
      // connection can succeed while the response hangs forever; without a timeout this
      // would block the whole polling loop (the deadline check below would never run).
      // `redirect: "manual"`: on a loopback bind the root path 302s to the canonical host
      // (127.0.0.1 is reserved for previews); the probe only needs to know the port answers,
      // so treat that 302 as ready rather than chasing it to a name that may resolve to ::1.
      const probeSignal = signal
        ? AbortSignal.any([AbortSignal.timeout(1000), signal])
        : AbortSignal.timeout(1000);
      const res = await fetch(url, { redirect: "manual", signal: probeSignal });
      if (res.status !== 503) {
        void res.body?.cancel();
        return { ready: true };
      }
      const body = (await res.text()).trim();
      if (body.startsWith(STARTING_TEXT)) {
        if (signal?.aborted) {
          return { ready: false, failure: describeReadinessFailure(signal.reason ?? lastError) };
        }
        if (!announcedStarting) {
          announcedStarting = true;
          opts?.onStarting?.();
        }
        if (Date.now() >= startingDeadline) {
          return { ready: false, failure: { kind: "unknown", detail: `HTTP 503: ${body}` } };
        }
        // The listener answered, so refresh the connection-error window (capped at
        // startingDeadline) without letting a later crash hang for the full starting budget.
        errorDeadline = Math.min(Date.now() + timeoutMs, startingDeadline);
        await pause(intervalMs, signal);
        continue;
      }
      if (body.startsWith(NO_PLATFORM_TEXT)) {
        return { ready: false, failure: { kind: "unknown", detail: `HTTP 503: ${body}` } };
      }
      return { ready: true };
    } catch (error) {
      if (signal?.aborted) {
        return { ready: false, failure: describeReadinessFailure(signal.reason ?? error) };
      }
      // The service isn't listening yet (or this probe timed out): retain the reason and keep polling.
      lastError = error;
    }
    if (Date.now() >= Math.min(errorDeadline, startingDeadline)) {
      return { ready: false, failure: describeReadinessFailure(lastError) };
    }
    await pause(intervalMs, signal);
  }
}

function pause(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done, { once: true });
  });
}

async function awaitWebReady(
  url: string,
  port: number,
  t: CliMessages,
  signal?: AbortSignal,
): Promise<boolean> {
  const readiness = await waitForReady(url, undefined, undefined, {
    startingTimeoutMs: STARTING_WAIT_MS,
    onStarting: () => process.stderr.write(`${t.client.serverStarting(url)}\n`),
    ...(signal !== undefined ? { signal } : {}),
  });
  if (readiness.ready) return true;
  process.stderr.write(
    `${t.webProbeFailed(url, readiness.failure.detail, readiness.failure.kind, port)}\n`,
  );
  process.exitCode = process.exitCode || 1;
  return false;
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
    .action(async (opts: { port?: string; host?: string }) => {
      const existing = await existingInstanceUrl();
      if (existing !== null) {
        process.stderr.write(t.serverAlreadyRunning(existing) + "\n");
        process.exitCode = 1;
        return;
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
      const existing = await existingInstanceUrl();
      if (existing !== null) {
        const existingPort = Number(new URL(existing).port) || DEFAULT_PORT;
        if (!(await awaitWebReady(existing, existingPort, t))) return;
        process.stdout.write(t.webAlreadyRunning(existing) + "\n");
        // Nothing is printed when attaching to a server that is already up: a server with
        // no admin password yet prints a first-login LINK, and that link's token lives only
        // in the running server's memory — this terminal cannot reproduce it, and should
        // not. Its own console has it; restarting reissues it.
        if (opts.open) openBrowser(existing + page);
        return;
      }
      const { host, port, exitSignal } = await startServer(opts, t);
      const url = browserUrl(host, port);
      if (!(await awaitWebReady(url, port, t, exitSignal))) return;
      process.exitCode = 0;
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
          en: "Build and run a trusted Workbench directory with temporary data",
          zh: "编译并运行可信工作台目录，使用临时数据",
        },
      },
      {
        id: "cli.workbench",
        key: "workbench",
        summary: {
          en: "Run a Workbench without a Project or Agent",
          zh: "不启动 Project 或 Agent，独立运行工作台",
        },
      },
      {
        id: "cli.workbench.open",
        key: "workbench.open",
        summary: {
          en: "Open a trusted, precompiled Workbench directory on this machine",
          zh: "在本机打开已预编译的可信工作台目录",
        },
      },
    ],
  },
})
export class WorkbenchOpenCommand {
  @Bind("cli.kit") kit!: CliCommandCode<CliMessages>;
  @Bind("cli.kit.run") run!: CliCommandCode<CliMessages>;
  @Bind("cli.workbench") group!: CliCommandCode<CliMessages>;
  @Bind("cli.workbench.open") command!: CliCommandCode<CliMessages>;
  setup() {
    this.kit = this.group = { register: () => {} };
    this.run = this.open(runKit);
    this.command = this.open(openWorkbench);
  }

  private open(start: (directory: string) => Promise<string>): CliCommandCode<CliMessages> {
    return {
      register: (command, ctx) => {
        node(command)
          .argument("<directory>")
          .option("--no-open", ctx.messages.serve.noOpen)
          .action(async (directory: string, opts: { open: boolean }) => {
            const url = await start(directory);
            console.log(url);
            if (opts.open) openBrowser(url);
          });
      },
    };
  }
}

async function runKit(directory: string): Promise<string> {
  const dir = await realpath(directory);
  const { buildWorkbench } = await import("@prismshadow/penguin-library-toolchain/workbench");
  const ts = await loadWorkbenchCompiler(resolveRoot());
  const root = await mkdtemp(join(tmpdir(), "penguin-kit-"));
  process.once("exit", () => rmSync(root, { recursive: true, force: true }));
  // npm pack omits node_modules, and Node still resolves the author's dependencies.
  const modules = join(dir, "node_modules");
  await mkdir(modules, { recursive: true });
  const builds = await mkdtemp(join(modules, ".kit-"));
  process.once("exit", () => rmSync(builds, { recursive: true, force: true }));
  let revision = 0;
  let current: string | undefined;
  return openWorkbench(dir, root, async (activate) => {
    const output = join(builds, String(++revision));
    let discard: string | undefined = output;
    try {
      if (!buildWorkbench(ts, dir, false, join(output, "dist"))) {
        throw Error('Expected a Workbench with main set to "./dist/index.js"');
      }
      copyFileSync(join(dir, "package.json"), join(output, "package.json"));
      cpSync(join(dir, "ui"), join(output, "ui"), {
        recursive: true,
        dereference: true,
        mode: constants.COPYFILE_FICLONE,
      });
      const entry = await activate(output);
      discard = current;
      current = output;
      return entry;
    } finally {
      // Failure discards only the candidate. Success has already retired the previous Host.
      if (discard) rmSync(discard, { recursive: true, force: true });
    }
  });
}
