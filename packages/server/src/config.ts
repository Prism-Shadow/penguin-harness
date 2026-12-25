/**
 * Server runtime config (ServerConfig) — parsed from environment variables.
 *
 * The data root directory is shared with the SDK / CLI (`resolveRoot()`:
 * PENGUIN_HOME or ~/.penguin/data); the SQLite index database defaults to
 * `<root>/web.db` (overridable via PENGUIN_WEB_DB, tests use ":memory:").
 * In production, the SPA is served statically once the frontend build output
 * directory (PENGUIN_WEB_DIST, the bundled web-dist/, or ../web/dist) is
 * detected to exist.
 * Docs: /docs/configuration § "Environment variables".
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveListenOptions } from "./hmr/listen-options.js";
import { offeredCli, type CliLaunch } from "./services/cli-shim.js";
import { resolvePluginMarketUrl } from "@prismshadow/penguin-library-plugin/market";
import {
  getServerCliOptions,
  type ServerCliOptions,
} from "@prismshadow/penguin-library-setting/server-env";

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_AUTH_SESSION_TTL_MS = 30 * DAY_MS;
const DEFAULT_AUTH_SESSION_RENEW_MS = 29 * DAY_MS;

export interface ServerConfig {
  /** Local data root directory (shared with the SDK/CLI). */
  root: string;
  /** HTTP listen address and port (defaults to 127.0.0.1:7364, deliberately avoiding common ports like 3000/8080). */
  host: string;
  /**
   * Listen port. `0` asks the OS for an ephemeral port (the desktop shell always does),
   * in which case the value is only a request: index.ts writes the ACTUAL bound port back
   * here once listening, because preview URLs are built from the server's own port rather
   * than the browser's (dev serves the SPA on a different port; see resolvePreviewTarget).
   */
  port: number;
  /**
   * Port the first-login link points at instead of `port` (PENGUIN_DEV_APP_PORT). `pnpm dev`
   * sets it to Vite's 7365: there the App is served by Vite, while this server only answers
   * the API, so a link on this server's own port lands on a page that does not exist. Only
   * that link uses it — previews and the Agents' API URL must keep reaching this server.
   *
   * OPTIONAL like cliEntry, and left out of HMR_INTERFACES: only index.ts reads it.
   */
  devAppPort?: number;
  /** SQLite database path; ":memory:" for test injection. */
  dbPath: string;
  /** Frontend static assets directory; whether it's enabled is decided by checking existence when the app is assembled. */
  webDist: string;
  /**
   * Origin that serves Workspace HTML previews (PENGUIN_PREVIEW_ORIGIN), e.g.
   * `https://preview.example.com`. It must differ from the App origin by **hostname** —
   * cookies ignore ports, so a second port would still share the session cookie. Unset
   * is the norm locally: the loopback counterpart (`127.0.0.1` <-> `localhost`) is
   * derived per request instead.
   */
  previewOrigin: string | null;
  /**
   * Trusted Penguin Go origin (PENGUIN_GO_ORIGIN); never supplied by a browser request.
   *
   * OPTIONAL like cliEntry: a runtime older than this field publishes none, and a pushed
   * platform must still boot there — authorization and balance consumers then use the
   * default `normalizePenguinGoOrigin(undefined)` returns.
   */
  penguinGoOrigin?: string;
  /**
   * Base URL of the ModelScope authorization bridge (MODELSCOPE_BRIDGE_URL), without a
   * trailing slash — e.g. `https://go.penguin.ooo/modelscope`. The harness sends the
   * start/poll exchange here and never to ModelScope itself: the bridge holds the OAuth
   * client secret. Unlike `penguinGoOrigin` this value carries a path prefix in production,
   * because the bridge is mounted under one and strips it from the incoming request.
   *
   * OPTIONAL for the same reason as penguinGoOrigin; ModelScopeAuthProvider defaults it.
   */
  modelscopeBridgeUrl?: string;
  /**
   * Fixed initial password for the seeded built-in admin (PENGUIN_SEED_ADMIN_PASSWORD),
   * used by automated tests and e2e. Null is the norm: the seed then generates a random
   * password that is hashed and discarded unseen, and the account is claimed through the
   * first-login link instead.
   */
  seedAdminPassword: string | null;
  /** Login session validity period (30 days). */
  authSessionTtlMs: number;
  /**
   * Sliding renewal threshold: a session validated with less than this much left is renewed to
   * the full TTL. Set one day below the TTL, so any session used at least a day after it was
   * issued renews — in practice a session in regular use never expires, and the TTL is the
   * idle timeout.
   */
  authSessionRenewMs: number;
  /**
   * Always null. There is no desktop mode any more — the server behaves the same whoever
   * started it — and PENGUIN_DESKTOP_TOKEN is no longer read. The member stays, null, only
   * because platforms pushed before its removal name it in the handshake (hmr/capabilities.ts
   * HMR_INTERFACES) and read null as "no desktop shell"; remove it at 1.0. Typed as a layer
   * older than this one may publish it (a platform pushed onto such a layer reads its value).
   */
  desktopToken: string | null;
  /**
   * PENGUIN_ACCEPT_OWN_ORIGIN=1: the origin check also takes the request's own origin
   * (OriginRule.acceptOwnOrigin) — the Penguin Remote transition the desktop app sets when it
   * starts a server; deleted with that transition in 0.3.0. Optional: a layer that predates it
   * publishes no value, and the platform falls back to `desktopToken` (public-origin.ts).
   */
  acceptOwnOrigin?: boolean;
  /**
   * Port announcement file (PENGUIN_PORT_FILE): once the App is up, the actual
   * bound port is written here — the supervising process's way to learn the port when
   * it starts the server with PORT=0.
   */
  portFile: string | null;
  /**
   * Trust `x-forwarded-proto` and `x-forwarded-host` from the request (PENGUIN_TRUST_PROXY=1),
   * each only as a single value (@prismshadow/penguin-library-http/public-origin). Off by default: the headers are
   * caller-supplied, so on a non-loopback bind an untrusted caller could set the scheme to
   * `https` to walk through the hot-update network gate (hmr/routes.ts) while actually speaking
   * plaintext, get session cookies stamped `Secure` over plain HTTP, which the browser then never
   * sends back (a sign-in that never takes), or choose where a provider's authorization
   * redirects. Enable this only behind a reverse proxy that terminates TLS, keeps `Host`,
   * overwrites `x-forwarded-proto` with one value and overwrites or strips `x-forwarded-host`
   * before the request reaches this process. The origin check reads the scheme alone, with the
   * raw `Host`. An HTTPS deployment that leaves it off issues session cookies WITHOUT the
   * `Secure` flag (auth/middleware.ts cookieOptions). The desktop shell always sets it.
   */
  trustProxy: boolean;
  /**
   * The published plugin market document this deployment reads (PENGUIN_PLUGIN_MARKET), or null
   * for the one embedded in the build alone. Unset = the community repository's; `off` = no
   * outbound request for the market, its document or its pictures; any other value replaces the
   * URL, and the pictures are read beside it (plugin/market.ts).
   *
   * OPTIONAL like `pluginIndexUrl`: a runtime older than this field publishes none, and the
   * market then reads the variable from its own process environment (http/routes/plugin-market.ts).
   */
  pluginMarketUrl?: string | null;
  /**
   * The CLI entry script this harness offers as `penguin` to the Agents it runs and in its
   * terminals — the file the `<root>/bin/penguin` shim runs (see services/cli-shim.ts).
   * `PENGUIN_CLI_ENTRY` when set: `penguin server|web` exports its own entry there, and the
   * desktop shell passes the bundled one to the server it forks. Otherwise, on a server running
   * from a checkout, that checkout's CLI: its source while the server runs from source, else its
   * build (offeredCli). Null = no CLI to offer; see cliLaunch for why.
   *
   * Related to but wider than the self-update endpoint's use of the same variable
   * (http/routes/version.ts), which accepts only an INSTALLED entry it can re-run as
   * `penguin update`: a checkout has no release to update to, but its CLI is exactly the
   * one an Agent working on that checkout should be running.
   *
   * OPTIONAL for the same reason: absent — a runtime older than this field — reads as null,
   * no CLI to offer and no shim written.
   */
  cliEntry?: string | null;
  /**
   * How the shim runs cliEntry and where it came from: the interpreter options before it (the
   * TypeScript loader for a source run), the checkout this server runs from, the origin, and —
   * when cliEntry is null on a checkout — why its CLI cannot run, which the shim and the
   * terminals then say instead of falling through to another installation's `penguin`.
   *
   * OPTIONAL like cliEntry, and for the same reason: a runtime older than this field publishes
   * none, which reads as a plain entry from an installation — no options, no checkout, nothing
   * to report.
   */
  cliLaunch?: Omit<CliLaunch, "entry">;
}

/**
 * Default frontend build output directory, first match wins:
 * - `<this package>/web-dist`: npm package layout — the release workflow copies the built
 *   web assets into the published package, so an `npm install` gets the Web UI too;
 * - `<install root>/web`: standalone release bundle layout (`lib/dist/penguin.js` beside `web/index.html`);
 * - `<this package>/../web/dist`: monorepo layout (resolves the same whether running
 *   from src or dist), also the fallback when neither exists.
 */
function defaultWebDist(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const bundled = path.resolve(here, "..", "web-dist");
  if (fs.existsSync(bundled)) return bundled;
  const installed = path.resolve(here, "..", "..", "web");
  if (fs.existsSync(path.join(installed, "index.html"))) return installed;
  // Standalone release archive where `@prismshadow/penguin-server` lives under
  // `<install>/lib/node_modules/@prismshadow/penguin-server/dist` beside `<install>/web`.
  const hoistedInstalled = path.resolve(here, "..", "..", "..", "..", "..", "web");
  if (fs.existsSync(path.join(hoistedInstalled, "index.html"))) return hoistedInstalled;
  // Fallback via the CLI entry (`<install>/lib/dist/penguin.js` beside `<install>/web`).
  const cliEntry = process.env.PENGUIN_CLI_ENTRY || process.argv[1];
  if (cliEntry) {
    let resolvedEntry = path.resolve(cliEntry);
    try {
      resolvedEntry = fs.realpathSync(resolvedEntry);
    } catch {
      // Keep unresolved path if realpath fails.
    }
    const besideEntry = path.resolve(path.dirname(resolvedEntry), "..", "..", "web");
    if (fs.existsSync(path.join(besideEntry, "index.html"))) return besideEntry;
  }
  return path.resolve(here, "..", "..", "web", "dist");
}

/**
 * The CLI this server offers (services/cli-shim.ts offeredCli), looked up from this
 * module's own location: `packages/server/src/…` under tsx — TypeScript source, so the
 * checkout's CLI source is offered — `packages/server/dist/…` when built, the desktop shell's
 * bundle in a source desktop run, all reached by the same walk to the workspace root.
 */
function cliLaunchFor(env: NodeJS.ProcessEnv): CliLaunch {
  const here = fileURLToPath(import.meta.url);
  return offeredCli({
    explicitEntry: env.PENGUIN_CLI_ENTRY,
    moduleDir: path.dirname(here),
    runsFromSource: /\.[cm]?tsx?$/.test(here),
    electron: process.versions.electron !== undefined,
  });
}

/**
 * PENGUIN_GO_ORIGIN and MODELSCOPE_BRIDGE_URL validators — the flow origins' vocabulary moved
 * to the model domain package (services+http+cli restack S1); re-exported here for the server's
 * own import paths (the routes read the default off them too).
 */
export {
  normalizePenguinGoOrigin,
  normalizeModelScopeBridgeUrl,
} from "@prismshadow/penguin-library-model/origins";
import {
  normalizeModelScopeBridgeUrl,
  normalizePenguinGoOrigin,
} from "@prismshadow/penguin-library-model/origins";

/**
 * Resolves the process-scoped runtime bootstrap config (`ServerConfig`) from the
 * 4 retained core env vars (`PENGUIN_HOME`, `PENGUIN_TRUST_PROXY`,
 * `PENGUIN_SEED_ADMIN_PASSWORD`, `PENGUIN_CLI_ENTRY`), deferred `PENGUIN_PORT_FILE`,
 * and explicit CLI startup options (`--host`, `--port`, `--web-dist`, `--dev-app-port`).
 *
 * Legacy fields (`previewOrigin`, `penguinGoOrigin`, `modelscopeBridgeUrl`,
 * `desktopToken`, `acceptOwnOrigin`, `pluginMarketUrl`) stay populated with their
 * defaults for HMR Option B handshake compatibility (`HMR_INTERFACES.config`);
 * runtime overrides live in `server_settings` via `ConfigStore`.
 */
export function resolveServerConfig(
  env: NodeJS.ProcessEnv = process.env,
  cliOpts: ServerCliOptions = getServerCliOptions(),
): ServerConfig {
  const { root, host, port } = resolveListenOptions(env, cliOpts);
  const devAppPort = cliOpts.devAppPort;
  if (
    devAppPort !== undefined &&
    (!Number.isInteger(devAppPort) || devAppPort < 1 || devAppPort > 65535)
  ) {
    throw new Error(`Invalid port configuration --dev-app-port=${String(devAppPort)}`);
  }
  const cli = cliLaunchFor(env);
  return {
    root,
    host,
    port,
    ...(devAppPort !== undefined ? { devAppPort } : {}),
    dbPath: path.join(root, "web.db"),
    webDist: cliOpts.webDist ?? defaultWebDist(),
    previewOrigin: null,
    penguinGoOrigin: normalizePenguinGoOrigin(undefined),
    modelscopeBridgeUrl: normalizeModelScopeBridgeUrl(undefined),
    // An empty/whitespace value is treated as unset, which leaves the seed to generate one.
    seedAdminPassword: env.PENGUIN_SEED_ADMIN_PASSWORD?.trim() || null,
    authSessionTtlMs: DEFAULT_AUTH_SESSION_TTL_MS,
    authSessionRenewMs: DEFAULT_AUTH_SESSION_RENEW_MS,
    desktopToken: null,
    acceptOwnOrigin: false,
    // TODO(env-cleanup): migrate PENGUIN_PORT_FILE to an internal `--port-file` CLI flag.
    portFile: env.PENGUIN_PORT_FILE?.trim() || null,
    trustProxy: env.PENGUIN_TRUST_PROXY === "1",
    pluginMarketUrl: resolvePluginMarketUrl(undefined),
    cliEntry: cli.entry,
    cliLaunch: {
      execArgs: cli.execArgs,
      checkout: cli.checkout,
      origin: cli.origin,
      unavailable: cli.unavailable,
    },
  };
}
