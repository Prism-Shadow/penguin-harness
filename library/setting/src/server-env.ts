/**
 * Server process environment and CLI startup option resolution.
 *
 * Keeps the server's environment contract deliberately small:
 * - Core 4 env vars: `PENGUIN_HOME`, `PENGUIN_TRUST_PROXY`,
 *   `PENGUIN_SEED_ADMIN_PASSWORD`, `PENGUIN_CLI_ENTRY`.
 * - Deferred internal IPC 3 env vars (TODO: migrate to internal CLI flags
 *   `--port-file` / `--supervised` in a follow-up cleanup):
 *   `PENGUIN_PORT_FILE`, `PENGUIN_SUPERVISED`, `PENGUIN_SERVE_CHILD`.
 *
 * Legacy server configuration env vars are rejected cleanly at startup with
 * migration guidance rather than silently ignored or crashing with a stack trace.
 * Generic shell variables (`HOST`, `PORT`) are intentionally NOT rejected so
 * ordinary user shells do not fail to start; callers use `--host` / `--port`.
 */

export const ALLOWED_SERVER_ENV_KEYS = [
  "PENGUIN_HOME",
  "PENGUIN_TRUST_PROXY",
  "PENGUIN_SEED_ADMIN_PASSWORD",
  "PENGUIN_CLI_ENTRY",
  // TODO(env-cleanup): migrate internal parent/child IPC vars to `--port-file` / `--supervised`.
  "PENGUIN_PORT_FILE",
  "PENGUIN_SUPERVISED",
  "PENGUIN_SERVE_CHILD",
] as const;

export type ServerProfile = "release" | "dev";

export interface ServerCliOptions {
  host?: string;
  port?: number;
  webDist?: string;
  devAppPort?: number;
  profile?: ServerProfile;
  machine?: boolean;
}

/** Removed server-configuration env vars and concise replacement guidance. */
export const REMOVED_SERVER_ENV_HINTS: Readonly<Record<string, string>> = {
  PENGUIN_WEB_DB: "SQLite database path is fixed at <PENGUIN_HOME>/web.db.",
  PENGUIN_WEB_DIST: "Pass --web-dist <dir> to the server command instead.",
  PENGUIN_DEV_APP_PORT: "Pass --dev-app-port <port> to the server command instead.",
  PENGUIN_PREVIEW_ORIGIN: "Configure preview_origin in server settings instead.",
  PENGUIN_GO_ORIGIN: "Configure penguin_go_origin in server settings instead.",
  MODELSCOPE_BRIDGE_URL: "Configure modelscope_bridge_url in server settings instead.",
  PENGUIN_ACCEPT_OWN_ORIGIN:
    "Removed transition variable; reverse-proxy deployments use PENGUIN_TRUST_PROXY=1.",
  PENGUIN_PLUGIN_MARKET: "Configure plugin_market_url in server settings instead.",
  PENGUIN_UPDATE_CHECK: "Configure update_check_enabled in server settings instead.",
  PENGUIN_PROFILE: "Pass --profile <release|dev> to the server command instead.",
  PENGUIN_MACHINE_HOME: "Machine home is fixed at ~/.penguin/machine.",
  PENGUIN_ALLOW_CORE_BOOT: "Removed internal environment variable.",
  PENGUIN_MACHINE: "Pass --machine to the server command instead.",
};

export interface RemovedEnvEntry {
  name: string;
  hint: string;
}

export class RemovedServerEnvError extends Error {
  constructor(readonly entries: readonly RemovedEnvEntry[]) {
    const lines = entries.map((e) => `  - ${e.name}: ${e.hint}`);
    super(
      `Unsupported removed server environment variable${entries.length === 1 ? "" : "s"}:\n${lines.join("\n")}`,
    );
    this.name = "RemovedServerEnvError";
  }
}

/** Returns every removed server env var that is currently set (non-blank) in `env`. */
export function findRemovedServerEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
): RemovedEnvEntry[] {
  const found: RemovedEnvEntry[] = [];
  for (const [name, hint] of Object.entries(REMOVED_SERVER_ENV_HINTS)) {
    const raw = env[name];
    if (raw !== undefined && raw.trim() !== "") {
      found.push({ name, hint });
    }
  }
  return found;
}

/** Throws {@link RemovedServerEnvError} if any removed server env var is set in `env`. */
export function assertNoRemovedServerEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
): void {
  const found = findRemovedServerEnv(env);
  if (found.length > 0) {
    throw new RemovedServerEnvError(found);
  }
}

function parsePortValue(raw: string, flag: string, allowZero: boolean): number {
  const trimmed = raw.trim();
  if (trimmed === "") {
    throw new Error(`Invalid port configuration ${flag}=${raw}`);
  }
  const n = Number(trimmed);
  const min = allowZero ? 0 : 1;
  if (!Number.isInteger(n) || n < min || n > 65535) {
    throw new Error(`Invalid port configuration ${flag}=${raw}`);
  }
  return n;
}

/**
 * Parses server startup flags from `argv` (both `--flag value` and `--flag=value`).
 * Unknown positional tokens (such as CLI subcommands `server` / `web`) and unrelated
 * flags are ignored so the same parser works whether invoked directly or via the CLI.
 */
export function parseServerCliArgs(argv: readonly string[]): ServerCliOptions {
  const opts: ServerCliOptions = {};
  const takeValue = (flag: string, inline: string | undefined, idx: number): [string, number] => {
    if (inline !== undefined) return [inline, idx];
    const next = argv[idx + 1];
    if (next === undefined) {
      throw new Error(`Missing value for ${flag}`);
    }
    return [next, idx + 1];
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--") break;
    if (arg === "--machine") {
      opts.machine = true;
      continue;
    }
    if (!arg.startsWith("--")) continue;
    const eq = arg.indexOf("=");
    const flag = eq === -1 ? arg : arg.slice(0, eq);
    const inline = eq === -1 ? undefined : arg.slice(eq + 1);

    if (flag === "--host") {
      const [val, nextIdx] = takeValue(flag, inline, i);
      i = nextIdx;
      const trimmed = val.trim();
      if (trimmed !== "") opts.host = trimmed;
    } else if (flag === "--port") {
      const [val, nextIdx] = takeValue(flag, inline, i);
      i = nextIdx;
      opts.port = parsePortValue(val, "--port", true);
    } else if (flag === "--web-dist") {
      const [val, nextIdx] = takeValue(flag, inline, i);
      i = nextIdx;
      const trimmed = val.trim();
      if (trimmed !== "") opts.webDist = trimmed;
    } else if (flag === "--dev-app-port") {
      const [val, nextIdx] = takeValue(flag, inline, i);
      i = nextIdx;
      opts.devAppPort = parsePortValue(val, "--dev-app-port", false);
    } else if (flag === "--profile") {
      const [val, nextIdx] = takeValue(flag, inline, i);
      i = nextIdx;
      const trimmed = val.trim();
      if (trimmed !== "dev" && trimmed !== "release") {
        throw new Error(`Invalid --profile=${val} (expected "release" or "dev")`);
      }
      opts.profile = trimmed;
    }
  }
  return opts;
}

/**
 * Registered process-wide symbol so separately bundled server and plugin code share the
 * active server CLI options without writing them back to `process.env`.
 */
export const SERVER_CLI_OPTIONS_GLOBAL = Symbol.for("penguin.server.cliOptions");

export function setServerCliOptions(opts: ServerCliOptions): void {
  (globalThis as Record<symbol, unknown>)[SERVER_CLI_OPTIONS_GLOBAL] = { ...opts };
}

export function getServerCliOptions(): ServerCliOptions {
  const stored = (globalThis as Record<symbol, unknown>)[SERVER_CLI_OPTIONS_GLOBAL];
  if (stored !== null && typeof stored === "object") {
    return stored as ServerCliOptions;
  }
  return {};
}
