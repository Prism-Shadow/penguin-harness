/**
 * Server process entry point: the whole startup lifecycle, as one ordered sequence.
 *
 * Importing this module STARTS the server — the CLI runs a server in its own process by
 * `await import("@prismshadow/penguin-server")` and nothing else, so main() is invoked at
 * module scope rather than exported.
 *
 * main() comes first in the file and is the sequence itself: each step is one PenguinServer
 * method, named after what it does and appearing in the order main() calls it. The order
 * carries real constraints — the proxy dispatcher before any outbound request, the instance
 * lock before the database opens, plugins loaded before the platform boots against them,
 * the platform (and with it the whole business surface) before the first request is
 * served — so each step documents the constraint it stands on.
 *
 * Tests never go through this file (they inject via app.request() instead).
 */
import fs from "node:fs";
import path from "node:path";
import type { Server as HttpServer } from "node:http";
import https, { type ServerOptions as HttpsServerOptions } from "node:https";
import { config as loadDotenv } from "dotenv";
import { serve } from "@hono/node-server";
import { bootAppDeps, createApp } from "./app.js";
import { HmrHost, blobEndpoint, hmrMain, probeEndpoint } from "@prismshadow/penguin-hmr";
import type { Hmr } from "@prismshadow/penguin-hmr";
import type { Instance } from "@prismshadow/penguin-core/kernel";
import { nodeFloorRefusal } from "@prismshadow/penguin-core";
import { packagedPlatform } from "./hmr/platform.js";
import { answerStartingUpgrades, startingResponse } from "./hmr/starting.js";
import {
  createL0SysSurface,
  isL0SysPath,
  isL0SysRequest,
  l0HttpsServerOptions,
  readL0BootstrapStdin,
  type L0BootstrapConfig,
  type L0SysSurface,
} from "./hmr/l0-sys.js";
import { liveNode } from "./hmr/live-node.js";
import { carriedBody, syncCarriedImage } from "./carried-image.js";
import type { PlatformApi, ServerHmrHost } from "./hmr/platform.js";
import type { ServerBoot } from "./app.js";
import { ADMIN_USER_ID } from "./auth/service.js";
import { resolveServerConfig, type ServerConfig } from "./config.js";
import { clearInitialAdminPassword, renderFirstLoginNotice } from "./initial-password.js";
import { applyProxySettings, installGlobalProxyDispatcher } from "./net/proxy.js";
import { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import { loadPlugins } from "./plugin/loader.js";
import { attachTerminalWebSocket } from "@prismshadow/penguin-library-terminal/ws";
import { originRule } from "@prismshadow/penguin-library-http/public-origin";
import { attachUpgradeSeam, platformUpgradeDeps } from "./hmr/upgrade-seam.js";
import { loopbackHostRoles } from "@prismshadow/penguin-library-platform/preview-token";
import { acquireServerLock, liveServerLock, releaseServerLock } from "./lock.js";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { migrateDataRoot as migrateRootLayout } from "./layout/migrate-data-root.js";
import {
  shellPortOf,
  wireShellUpdatePort,
} from "@prismshadow/penguin-library-setting/desktop-update-port";
import type { Settings } from "@prismshadow/penguin-library-setting";
import type { Errors } from "@prismshadow/penguin-library-observability";
import type { Auth } from "@prismshadow/penguin-library-auth";

/**
 * The startup lifecycle: one line per step, in the order they have to happen.
 *
 * This is the file's table of contents — each call below is a PenguinServer method, and
 * reading them top to bottom is the whole of what starting a server does.
 */
async function main(): Promise<void> {
  const server = new PenguinServer();
  server.requireNodeFloor();
  server.loadEnv();
  await server.readBootstrap();
  server.installProxy();
  server.readConfig();
  await server.ensureSoleInstance();
  server.listen();
  server.installProcessHandlers();
  if (server.isL0Mode()) {
    await server.startL0Surface();
  } else {
    await server.bootFullPlatform();
  }
  await server.announce();
}

/**
 * One server process, one method per lifecycle step.
 *
 * The steps are not independent: each reads what the ones before it produced. main() is
 * the only caller and runs them in order, which is what lets the spine fields below be
 * read without a null check from the step after the one that assigns them.
 */
class PenguinServer {
  /** Set at seed when this server still has no admin password; printed once the port is known. */
  private pendingFirstLoginNotice = false;

  /** Assigned by readConfig(); every later step reads it. */
  private config!: ServerConfig;
  /** Assigned by loadPlugins(); published to the platform tree by buildDeps(). */
  private plugins?: PluginHost;
  /** Assigned by createHost(): the store and the swap, built over the packaged platform. */
  private host?: ServerHmrHost;
  /** Assigned by buildDeps(); the merged runtime + business view (see app.ts). */
  private deps?: ServerBoot;
  /** Assigned by buildApp(). */
  private app?: ReturnType<typeof createApp>;
  /** TLS options extracted by readBootstrap(); holds cert/key only, never the L0 Bearer token. */
  private l0TlsOptions: HttpsServerOptions | null = null;
  /** Handed off once to createL0SysSurface() and cleared immediately so the token stays closure-only. */
  private pendingL0Bootstrap: L0BootstrapConfig | null = null;
  /** Assigned by startL0Surface() when PENGUIN_L0_MODE=1. */
  private l0Surface: L0SysSurface | null = null;
  /** Single-flight latch for in-place L0 -> Full Mode promotion on the same port. */
  private promoteInFlight: Promise<void> | null = null;
  /** Set once Full platform boot has started and failed; prevents retrying on dirty HMR/DB state. */
  private promoteError: Error | null = null;
  /** Single-owner guard for disposing Full Mode resources across rollback and shutdown. */
  private fullDisposeInFlight: Promise<void> | null = null;
  /** Assigned by listen(). */
  private httpServer!: ReturnType<typeof serve>;
  /** Resolves with the port the OS actually bound, once the listener is up. */
  private bound!: Promise<number>;
  private resolveBound!: (port: number) => void;

  /** The `::1` companion listener, when one was opened — see openIpv6Loopback(). */
  private ipv6Loopback: ReturnType<typeof serve> | null = null;

  private shuttingDown = false;

  /**
   * The current App's auth service — resolved per call, since a hot swap replaces the tree, and
   * the last one resolved while a swap has the tree disposed (hmr/live-node.ts). Assigned by
   * buildDeps().
   */
  private auth!: () => Auth;

  /**
   * The process-level handlers' record of an error. A tree that cannot answer (mid-swap, a
   * generation without one) must not turn the record into a second failure: the console
   * line above the call is the record then, and a rejection stays the localized failure it
   * was instead of becoming the exception that exits the process.
   */
  private recordProcessError(err: Error, code: "uncaught_exception" | "unhandled_rejection"): void {
    if (this.deps === undefined) return;
    try {
      this.deps.tree
        .api<Errors>("ObservabilityModule", "Errors")
        .record({ source: "process", err, code });
    } catch (recordErr) {
      console.error(
        `[server] the error above could not be recorded: ${recordErr instanceof Error ? recordErr.message : String(recordErr)}`,
      );
    }
  }

  /** `.env` may itself define HTTP_PROXY, so it is loaded before the dispatcher reads one. */
  /**
   * Refuses a Node below the floor before anything else runs: `engines` is advice, and a
   * source checkout's `pnpm dev` (or an npm-installed CLI starting this server) runs on
   * whatever Node the machine has, where the program fails later and less clearly (see core's
   * node-floor.ts). The desktop app's server runs on Electron's own Node, above the floor.
   */
  requireNodeFloor(): void {
    const refusal = nodeFloorRefusal();
    if (refusal === null) return;
    console.error(refusal);
    process.exit(EXIT_NODE_BELOW_FLOOR);
  }

  loadEnv(): void {
    loadDotenv({ quiet: true });
  }

  isL0Mode(): boolean {
    return process.env.PENGUIN_L0_MODE === "1";
  }

  async readBootstrap(): Promise<void> {
    if (process.env.PENGUIN_BOOTSTRAP_STDIN === "1") {
      const cfg = await readL0BootstrapStdin();
      this.l0TlsOptions = l0HttpsServerOptions(cfg);
      if (this.isL0Mode()) this.pendingL0Bootstrap = cfg;
    } else if (this.isL0Mode()) {
      console.error("PENGUIN_L0_MODE=1 requires PENGUIN_BOOTSTRAP_STDIN=1 with TLS 1.3 + token.");
      process.exit(1);
    }
  }

  async startL0Surface(): Promise<void> {
    await this.bound;
    const bootstrap = this.pendingL0Bootstrap!;
    this.pendingL0Bootstrap = null;
    const host = this.createHost();
    this.l0Surface = createL0SysSurface(bootstrap, {
      hmrProbe: (req) => probeEndpoint(host, req),
      hmrBlob: (req) => blobEndpoint(host, req),
      promote: () => this.promoteToFull(),
      isPromoted: () => this.app !== undefined,
    });
    this.l0Surface.attachUpgrade(this.httpServer as unknown as HttpServer);
    if (this.ipv6Loopback !== null) {
      this.l0Surface.attachUpgrade(this.ipv6Loopback as unknown as HttpServer);
    }
  }

  /**
   * Boots the full platform (data root migration, carried image sync, HMR host, plugins, DB,
   * admin seed, Hono App). Called directly in Full Mode or in-place via `promoteToFull()`.
   * Publishes `this.app` and desktop IPC listeners only after every startup step succeeds.
   */
  async bootFullPlatform(opts: { exitOnMigrationFailure?: boolean } = {}): Promise<void> {
    await this.migrateDataRoot(opts.exitOnMigrationFailure ?? true);
    await this.syncCarriedImage();
    await this.bootHmrAndApp();
  }

  private async bootHmrAndApp(): Promise<void> {
    let builtApp: ReturnType<typeof createApp> | null = null;
    await hmrMain(
      this.createHost(),
      (instance) => this.replace(instance),
      async (hmr) => {
        await this.loadPlugins();
        await this.buildDeps(hmr);
        this.applyPersistedProxy();
        await this.seedAdmin();
        await this.printFirstLoginNotice();
        builtApp = createApp(this.deps!);
      },
    );
    if (this.shuttingDown) {
      throw new Error("Server is shutting down");
    }
    this.publishApp(builtApp!);
  }

  /**
   * Promotes this running single-port server from bare L0 mode to Full Mode in-place.
   * Pre-boot layout migration failures leave L0 clean and retryable; failures once HMR/DB
   * boot has started latch as terminal (restart L0 to retry) so dirty state is never reused.
   */
  async promoteToFull(): Promise<void> {
    if (this.shuttingDown) throw new Error("Server is shutting down");
    if (this.app !== undefined) return;
    if (this.promoteError !== null) throw this.promoteError;
    if (this.promoteInFlight !== null) return this.promoteInFlight;
    const run = (async () => {
      await this.migrateDataRoot(false);
      await this.syncCarriedImage();
      try {
        await this.bootHmrAndApp();
      } catch (err) {
        const failure = err instanceof Error ? err : new Error(String(err));
        this.promoteError = new Error(
          `Promotion failed after boot started (restart server to retry): ${failure.message}`,
        );
        await this.disposeFullResources(true);
        throw failure;
      }
    })();
    this.promoteInFlight = run;
    try {
      await run;
    } finally {
      if (this.app === undefined && this.promoteError === null) this.promoteInFlight = null;
    }
  }

  /**
   * Outbound proxy support, installed at the earliest point: sets the global dispatcher
   * the runtime's fetch resolves per call, starting from the defaults (app switch on, no
   * explicit address). The persisted values can only be read once the database is
   * open, so they arrive later through applyPersistedProxy() — nothing in between makes an
   * outbound request. See net/proxy.ts.
   */
  installProxy(): void {
    installGlobalProxyDispatcher();
  }

  /** Resolves the process configuration, which comes from the environment only (config.ts). */
  readConfig(): void {
    this.config = resolveServerConfig();
  }

  /**
   * The root's record, reconciled against the harness image this program carries — before
   * anything reads the root (the lock file lives beside the record, the HMR restore reads
   * it, the CLI shim names it). A start that cannot copy says so on the console and
   * continues: the root keeps whatever record it had, which is what the reconciliation
   * promises (a pushed record is never touched; an unreadable one is left to be reported).
   *
   * Called only after listen() has acquired this root's lock (see main): the process that
   * reconciles is the one that owns the root, so the copy cannot interleave with a live
   * server's push — the losing start never reaches this line.
   */
  async syncCarriedImage(): Promise<void> {
    const outcome = await syncCarriedImage(this.config.root, carriedBody());
    switch (outcome.kind) {
      case "copied":
        console.log(
          `[server] harness image copied into ${this.config.root}` +
            (outcome.source.revision ? ` (${outcome.source.revision})` : ""),
        );
        break;
      case "failed":
        console.warn(`[server] could not copy the harness image: ${outcome.detail}`);
        break;
      default:
        break; // current / kept / absent are the ordinary no-news answers
    }
  }

  /**
   * Single instance per data root: web.db is single-writer and the scheduler must not run
   * twice, so refuse to start when a live server already owns this root — BEFORE opening
   * the database. The CLI and the desktop shell pre-check the same lock for a friendlier
   * path (open / attach to the existing instance); this is the in-process backstop.
   */
  async ensureSoleInstance(): Promise<void> {
    const existing = await liveServerLock(this.config.root);
    if (existing === null) return;
    console.error(
      `Another PenguinHarness server is already running on this data root (pid ${existing.pid}).`,
    );
    console.error(`Existing instance: http://localhost:${existing.port}/`);
    process.exit(EXIT_ALREADY_RUNNING);
  }

  /**
   * The data root's one-time layout migration (core's state/layout-migration/, PRFC-0034):
   * Project folders into `projects/`, Benchmarks into the Evaluation Center's data folder. Run
   * once the listener is up — the lock is this process's then (onListening) — and before the
   * platform, so before every route, runtime, file watcher and the plugin loader; meanwhile the
   * port answers the starting response. web.db is opened for it alone, to rewrite the paths it
   * stores, and closed again. The platform runs the same migration before it builds anything,
   * which finds nothing left to do here (layout/migrate-data-root.ts).
   *
   * A migration that stops ends the start: its sentence (a Project called `projects`, a folder
   * that cannot be moved) is printed as an `Error:` line, which the desktop app's start dialog
   * and a machine's start failure show, and the process exits without serving.
   */
  async migrateDataRoot(exitOnFailure = true): Promise<void> {
    await this.bound;
    let failure: unknown = null;
    const db = openDatabase(this.config.dbPath);
    try {
      await migrateRootLayout(this.config.root, db, (line) => console.log(line));
    } catch (err) {
      failure = err;
    } finally {
      db.close();
    }
    if (failure === null) return;
    if (!exitOnFailure) throw failure;
    const name = failure instanceof Error ? failure.name : "Error";
    console.error(`${name}: ${failure instanceof Error ? failure.message : String(failure)}`);
    this.cleanupInstanceFiles();
    process.exit(EXIT_LAYOUT_MIGRATION);
  }

  /**
   * A SHIM, since the platform loads its own (plugin/loader.ts's loadPluginHost, called from
   * the platform's create()). Which plugins a deployment runs, and how that list is read, is
   * policy — it ships by push, and a machine whose program predates a new rule must still
   * learn it. What this keeps working is one case: a platform OLDER than that move, pushed
   * onto this runtime, which claims the host and never builds one. It goes when no such
   * platform is worth rolling back to.
   *
   * A plugin that fails to load is skipped with a warning instead of taking the server
   * down: the capability it would have provided stays unavailable, which a deployment can
   * recover from, whereas a server that refuses to boot serves nobody.
   */
  async loadPlugins(): Promise<void> {
    this.plugins = new PluginHost();
    const result = await loadPlugins(this.config.root);
    for (const entry of result.loaded) {
      // Only held here — the platform boots the modules inside its own tree, per App. A
      // module name clash is a LOAD failure, isolated per entry like an import failure.
      try {
        this.plugins.use(entry);
      } catch (err) {
        result.failed.set(entry.specifier, err instanceof Error ? err.message : String(err));
      }
    }
    for (const [specifier, reason] of result.failed) {
      console.error(`[plugins] skipped ${specifier}: ${reason}`);
    }
  }

  /**
   * Builds the service graph: opens the database, publishes the runtime capabilities —
   * the loaded plugin host among them — and boots the platform, whose create() assembles
   * the whole business surface (services, routes, the scheduler) and delivers the plugin
   * hooks. The host is handed in rather than registered here because the platform boots
   * INSIDE bootAppDeps: everything it claims has to be in the registry first, and the
   * registry is the only way a pushed bundle — compiled standalone — can reach these
   * plugin objects at all (see plugin/index.ts's pluginHostFrom).
   */
  /** The store and the swap, ahead of everything that boots against them (hmrMain takes it first). */
  createHost(): ServerHmrHost {
    this.host ??= new HmrHost<PlatformApi>(this.config.root, packagedPlatform);
    return this.host;
  }

  async buildDeps(hmr: Hmr<PlatformApi>): Promise<void> {
    this.deps = await bootAppDeps(this.config, [], this.plugins, undefined, this.host!, hmr);
    this.auth = liveNode<Auth>(this.deps, "IdentityModule", "Auth");
  }

  /**
   * What the layer refreshes once a generation is current (hmrMain's replace): the instance
   * it resolves nodes from. Everything read through `deps.tree` — the auth for the socket
   * and the hot-update gate, the settings, the error recorder — is the new generation's from
   * here; and because `tree` is read off the instance each time, an App that re-assembles
   * itself inside that instance (a plugin change, no push) is followed too — a snapshot of
   * the tree would keep answering from the disposed App.
   */
  replace(instance: Instance<PlatformApi>): void {
    if (this.deps !== undefined) this.deps.instance = instance;
  }

  /**
   * The database is open now: bring the dispatcher in line with the persisted proxy
   * settings (absent rows read as the defaults: app switch on, no explicit address) before
   * the first possible outbound request (update check, LLM calls — all behind HTTP
   * handlers).
   */
  applyPersistedProxy(): void {
    const settings = this.deps!.tree.api<Settings>("SettingsModule", "Settings");
    applyProxySettings({
      proxyForApp: settings.getProxyForApp(),
      proxyUrl: settings.getProxyUrl(),
    });
  }

  /**
   * Assembles the layer's middleware and routes; from here the listening port answers
   * with them, and no longer with the starting response. The terminal stream and the
   * contributed WebSocket endpoints are upgrades, which never reach the fetch handler — they
   * are bound on each Node listener here, once the platform they ask exists.
   *
   * Last of the steps that build anything, after the admin seed: until here the platform may
   * still be assembling (the seed's re-assembly on a fresh root), and a request that reached it
   * in that window met a tree with no modules in it.
   */
  private publishApp(app: ReturnType<typeof createApp>): void {
    this.wireDesktopHandlers();
    this.app = app;
    attachTerminalWebSocket(this.httpServer as unknown as HttpServer, this.terminalWebSocketDeps());
    attachUpgradeSeam(this.httpServer as unknown as HttpServer, this.upgradeSeamDeps());
    if (this.ipv6Loopback !== null) {
      attachTerminalWebSocket(
        this.ipv6Loopback as unknown as HttpServer,
        this.terminalWebSocketDeps(),
      );
      attachUpgradeSeam(this.ipv6Loopback as unknown as HttpServer, this.upgradeSeamDeps());
    }
  }

  /**
   * Built-in admin seed (idempotent): creates admin and adopts default_project when the
   * users table is empty. The seed password is random, hashed, and discarded — nobody ever
   * sees it — so a server that still has no admin password of its own prints a one-time
   * sign-in LINK instead, carrying this boot's first-login token. The notice re-prints on
   * every start until a password is set, because the link is regenerated every start.
   *
   * Nothing is printed in desktop mode: the shell's own window signs in through its one-shot
   * token, so a link in a log would be a credential nobody needs. Nothing is printed either
   * when the pinned PENGUIN_SEED_ADMIN_PASSWORD is still the admin's actual password — the
   * operator knows it. The pin alone is not enough: an offline reset-admin-password replaces
   * the password with an unknowable one while the pin stays configured, and the rescue flow
   * IS this link, so the gate verifies the pin against the hash rather than trusting it.
   *
   * The sweep runs unconditionally: a root carried over from a build that stored the
   * plaintext must not keep holding it (see initial-password.ts).
   *
   * Part of the startup, so it runs before the App answers (buildApp): on a fresh root the
   * default_project it provisions lists the preinstalled modules (PRFC-0030), which re-assembles
   * the App — the running tree is disposed before its successor is built.
   */
  async seedAdmin(): Promise<void> {
    await this.auth().seedAdmin();
    clearInitialAdminPassword(this.config.root);
    if (this.config.desktopToken !== null) return;
    if (!this.auth().adminPasswordIsInitial()) return;
    const pinned = this.config.seedAdminPassword;
    if (pinned !== null && (await this.auth().adminPasswordIs(pinned))) return;
    this.pendingFirstLoginNotice = true;
  }

  /**
   * Opens the HTTP listener. The port is bound before the platform exists: until buildApp()
   * it answers the starting response — a request the 503, a WebSocket handshake a close with
   * 1013 (hmr/starting.ts) — so a client that arrives early sees "starting" and comes back on
   * its own, rather than a refused connection, and nothing it sends reaches a platform still
   * being built. Everything that needs the port the OS actually handed out (PORT=0 asks for an
   * ephemeral one) waits for onListening().
   */
  private scheme(): "https" | "http" {
    return this.l0TlsOptions !== null ? "https" : "http";
  }

  private serveOptions(hostname: string, port: number) {
    return {
      // `env` carries the Node request: app.ts sets an event stream's idle timeout on its socket.
      fetch: (request: Request, env: Parameters<ReturnType<typeof createApp>["fetch"]>[1]) => {
        if (this.l0Surface !== null && isL0SysRequest(request.url)) {
          return this.l0Surface.fetch(request);
        }
        return (
          this.app?.fetch(request, env) ?? this.l0Surface?.fetch(request) ?? startingResponse()
        );
      },
      hostname,
      port,
      ...(this.l0TlsOptions !== null
        ? {
            createServer: https.createServer,
            serverOptions: this.l0TlsOptions,
          }
        : {}),
    };
  }

  listen(): void {
    // The listener's callback records this process as the root's server (the lock); the
    // root has to exist for that, and the database that used to create it is now opened
    // later, inside start.
    fs.mkdirSync(this.config.root, { recursive: true });
    this.bound = new Promise((resolve) => {
      this.resolveBound = resolve;
    });
    this.httpServer = serve(this.serveOptions(this.config.host, this.config.port), (info) =>
      this.onListening(info.port),
    );
    answerStartingUpgrades(
      this.httpServer as unknown as HttpServer,
      () => this.app !== undefined || this.l0Surface !== null,
    );
  }

  /**
   * Announces the port (PENGUIN_PORT_FILE), the last step of startup. The port is bound
   * long before this — a client that arrives early is answered rather than refused — but
   * the announcement means the App is up, because that is what a reader waits for: the
   * desktop shell opens its window on it. Between the bind and here every request gets the
   * starting response instead.
   */
  async announce(): Promise<void> {
    const port = await this.bound;
    if (this.config.portFile !== null) {
      writePortFile(this.config.portFile, port);
    }
    if (this.l0TlsOptions !== null) {
      process.stdout.write(
        `PENGUIN_L0_READY ${JSON.stringify({
          ready: true,
          mode: this.isL0Mode() ? "l0" : "full",
          scheme: "https",
          host: this.config.host,
          port,
          pid: process.pid,
          instanceId: this.l0Surface?.instanceId ?? null,
        })}\n`,
      );
    }
  }

  /**
   * Signals, the desktop quit path and the process-level error fallback. Registered after
   * listen(), so shutdown() can never fire before there is a listener for it to close.
   */
  installProcessHandlers(): void {
    process.on("SIGINT", () => void this.shutdown("SIGINT"));
    process.on("SIGTERM", () => void this.shutdown("SIGTERM"));

    // Process-level error fallback: once a background fire-and-forget promise (title
    // generation, Session drive, etc.) throws, the error reaches the process without
    // passing through any catch — persist it first for a record, then handle each case
    // according to its nature.
    process.on("uncaughtException", (err) => {
      console.error(`[server] Uncaught exception: ${err.stack ?? err.message}`);
      this.recordProcessError(err, "uncaught_exception");
      // From this point the process state can't be trusted (the error was never converged
      // by any catch): don't swallow it — wrap up per existing shutdown semantics and exit
      // with a nonzero code (equivalent to Node's default crash exit, just with an extra
      // persist and graceful wrap-up).
      // Must exit even if shutdown itself errors — never let "caught a fatal error" turn
      // into "the process limps along in a broken state".
      void this.shutdown("uncaughtException", 1).catch(() => process.exit(1));
    });
    process.on("unhandledRejection", (reason) => {
      const err = reason instanceof Error ? reason : new Error(String(reason));
      console.error(`[server] Unhandled promise rejection: ${err.stack ?? err.message}`);
      this.recordProcessError(err, "unhandled_rejection");
      // Unlike uncaughtException, this **doesn't** exit: a rejected promise is a localized
      // failure of some background task, and the process state isn't compromised; dragging
      // down the entire service for it (Node's default behavior) isn't worth it — persist +
      // log, then keep serving.
    });
  }

  private wireDesktopHandlers(): void {
    this.deps?.desktop?.onShutdownRequest(() => void this.shutdown("desktop-shutdown"));
    if (this.deps !== undefined && this.deps.desktop !== null) {
      const shellPort = shellPortOf(process);
      if (shellPort !== null) {
        wireShellUpdatePort(this.deps.desktop, shellPort, this.deps.shellFrames);
      }
    }
  }

  /** Everything derived from the actual bound port, run once the listener is up. */
  private onListening(port: number): void {
    console.log(`penguin-server started: ${this.scheme()}://${this.appHost()}:${port}`);
    console.log(`Data root: ${this.config.root}`);
    if (!this.isL0Mode()) {
      console.log(`SQLite: ${this.config.dbPath}`);
      // Named for the same reason the data root is: it is the one path the static tail
      // serves from when no pushed web version is restored, and the only trace of a wrong
      // PENGUIN_WEB_DIST or a missing build is otherwise a 404 on every page.
      console.log(`Web dist: ${this.config.webDist}`);
      if (!fs.existsSync(path.join(this.config.webDist, "index.html"))) {
        console.warn(
          `[server] Web dist has no index.html; the Web App answers 404 unless a pushed web ` +
            `version is restored. Build packages/web or point PENGUIN_WEB_DIST at a build.`,
        );
      }
    }
    if (this.config.desktopToken !== null) console.log("Desktop mode: enabled");
    // PORT=0 asked for an ephemeral port: record the real one so everything derived from
    // the server's own port is correct — Workspace preview URLs above all, which are built
    // from the bind port on purpose (see resolvePreviewTarget) and would otherwise point at
    // port 0 and fail to load. deps.config is this same object, so both route call sites
    // (me.ts, sessions.ts) observe the update.
    this.config.port = port;
    // The root exists by now (openDatabase created it), and the pre-start check found no
    // live owner — record ourselves as this root's server.
    acquireServerLock(this.config.root, {
      pid: process.pid,
      port,
      startedAt: new Date().toISOString(),
    });
    if (this.config.host === "127.0.0.1" || this.config.host === "localhost") {
      this.openIpv6Loopback(port);
    }
    this.resolveBound(port);
  }

  /**
   * The one-time sign-in link, last in the startup sequence so it is what a console is
   * left showing rather than something scrolled past. Minting here rather than at seed
   * time is what keeps "exists" and "was printed" the same thing for a setup session: the
   * modes that decline to print never ask for one. The URL needs the port the OS actually
   * handed out, which PORT=0 only settles once the listener is up — unless `pnpm dev` named
   * the port the App is served on (`devAppPort`).
   */
  async printFirstLoginNotice(): Promise<void> {
    if (!this.pendingFirstLoginNotice) return;
    const bound = await this.bound;
    const port = this.config.devAppPort ?? bound;
    const link = this.auth().mintFirstLogin();
    if (link === null) return;
    const token = encodeURIComponent(link);
    console.log(
      renderFirstLoginNotice(
        `${this.scheme()}://${this.appHost()}:${port}/api/auth/claim?token=${token}`,
      ),
    );
  }

  /**
   * On a loopback bind the App is canonicalized onto one name (`localhost`) and its
   * counterpart is reserved for previews, so advertise the canonical name — the other one
   * only 302s back here for App routes (see the canonical-host guard in app.ts).
   */
  private appHost(): string {
    // A wildcard bind is not an address anyone can open — `http://0.0.0.0:<port>` fails in a
    // browser. Whoever reads this console is on the machine, where `localhost` reaches it;
    // someone connecting from elsewhere substitutes the host they use to reach this box.
    if (this.config.host === "0.0.0.0" || this.config.host === "::") return "localhost";
    return loopbackHostRoles(this.config.host)?.app ?? this.config.host;
  }

  /**
   * Second loopback listener so the preview origin is actually reachable.
   *
   * Workspace HTML previews are served from the loopback counterpart of the host the App
   * is used on (`127.0.0.1` <-> `localhost`). On most systems `localhost` resolves to
   * `::1` first, so a server bound only to `127.0.0.1` would leave every preview URL
   * refusing connections. Binding `::1` as well closes that gap. Failure is non-fatal —
   * the App keeps working, previews just fall back.
   *
   * Takes the ACTUAL bound port rather than resolving the configured one again: with
   * PORT=0 both listeners resolving 0 independently would land on two different ports and
   * every preview URL (same port, counterpart host) would refuse connections.
   */
  private openIpv6Loopback(port: number): void {
    const loopback = serve(this.serveOptions("::1", port));
    this.ipv6Loopback = loopback;
    loopback.on("error", (err: NodeJS.ErrnoException) => {
      console.warn(
        `[server] IPv6 loopback listener unavailable (${err.code ?? err.message}); previews via localhost may not resolve.`,
      );
    });
    answerStartingUpgrades(
      loopback as unknown as HttpServer,
      () => this.app !== undefined || this.l0Surface !== null,
    );
    // The terminal stream is bound on every listener in buildApp(), this one included, or
    // the terminal only works on whichever address the browser happened to resolve; a
    // loopback opened after buildApp() (never in practice) gets it here.
    if (this.l0Surface !== null) {
      this.l0Surface.attachUpgrade(loopback as unknown as HttpServer);
    }
    if (this.app !== undefined) {
      attachTerminalWebSocket(loopback as unknown as HttpServer, this.terminalWebSocketDeps());
      attachUpgradeSeam(loopback as unknown as HttpServer, this.upgradeSeamDeps());
    }
  }

  /**
   * The contributed WebSocket endpoints' wiring, beside the terminal's on every listener: each
   * upgrade goes to the current generation's HTTP surface (`HttpModule.upgrades`), and to the
   * extension's legacy gate when that generation predates the slot (hmr/upgrade-seam.ts).
   */
  private upgradeSeamDeps() {
    const base = platformUpgradeDeps(this.deps!.hmr, (line: string) => console.log(line));
    return {
      ...base,
      reserved: (pathname: string) => base.reserved(pathname) || isL0SysPath(pathname),
    };
  }

  /** Terminal WebSocket wiring, shared by every listener this process opens. */
  private terminalWebSocketDeps() {
    const auth = () => this.auth();
    return {
      hmr: this.deps!.hmr,
      ...originRule(this.deps!.config),
      // A getter: the upgrade handler asks per handshake, and gets the current generation's.
      get authService() {
        return auth();
      },
      log: (line: string) => console.log(line),
    };
  }

  /**
   * Graceful shutdown, idempotent across every path that can trigger it: interrupt all
   * active runs (pending approvals converge to deny), wait ≤5s for wrap-up, then close
   * HTTP and SQLite.
   */
  /**
   * `exitCode` undefined leaves the code to `process.exitCode`: the platform's restart step
   * presets core's SERVER_RESTART_EXIT_CODE there and raises SIGTERM, so this same shutdown
   * is how the process leaves for its supervisor to relaunch (services/process-restart.ts).
   */
  /** Single-owner teardown of Full Mode resources (shared by failed promote & shutdown). */
  private disposeFullResources(closeDb: boolean): Promise<void> {
    if (this.fullDisposeInFlight !== null) return this.fullDisposeInFlight;
    this.fullDisposeInFlight = (async () => {
      const deps = this.deps;
      const plugins = this.plugins;
      const host = this.host;
      this.deps = undefined;
      this.plugins = undefined;
      this.pendingFirstLoginNotice = false;
      if (deps !== undefined) {
        try {
          await (await deps.hmr.ensure()).api.shutdown();
        } catch {
          // Best-effort drain when rolling back an incomplete boot or shutting down.
        }
        if (plugins !== undefined) {
          try {
            await Promise.race([
              plugins.dispose(),
              new Promise<void>((resolve) => setTimeout(resolve, 5000).unref()),
            ]);
          } catch {
            // Best-effort plugin teardown.
          }
        }
        try {
          deps.hmr.dispose();
        } catch {
          // Ensure channels and db are still released if HMR dispose throws.
        }
        try {
          deps.channels.dispose();
        } catch {
          // Best-effort channel teardown.
        }
        if (closeDb) {
          try {
            deps.db.close();
          } catch {
            // Best-effort db close.
          }
        }
      } else {
        if (plugins !== undefined) {
          try {
            await plugins.dispose();
          } catch {
            // Best-effort plugin teardown.
          }
        }
        if (this.app === undefined && host !== undefined) {
          try {
            host.dispose();
          } catch {
            // Best-effort host sweep.
          }
        }
      }
    })();
    return this.fullDisposeInFlight;
  }

  private async shutdown(signal: string, exitCode?: number): Promise<void> {
    if (this.shuttingDown) return;
    this.shuttingDown = true;
    console.log(`Received ${signal}, shutting down…`);
    await this.l0Surface?.dispose();
    if (this.promoteInFlight !== null) {
      // Wait up to 5s for an in-flight promotion to settle before sweeping shared resources;
      // if boot is stuck past the deadline, exit directly rather than racing teardown with boot.
      const settled = await Promise.race([
        this.promoteInFlight.then(
          () => true,
          () => true,
        ),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 5000).unref()),
      ]);
      if (!settled) {
        this.cleanupInstanceFiles();
        process.exit(exitCode ?? 1);
      }
    }
    const db = this.deps?.db;
    await this.disposeFullResources(false);
    this.ipv6Loopback?.close();
    this.httpServer.close(() => {
      try {
        db?.close();
      } catch {
        // Already closed by failed promotion rollback.
      }
      this.cleanupInstanceFiles();
      process.exit(exitCode);
    });
    // Fallback: a long-lived SSE connection may block the close callback, so force exit after 1s.
    setTimeout(() => {
      try {
        db?.close();
      } catch {
        // Already closed.
      }
      this.cleanupInstanceFiles();
      process.exit(exitCode);
    }, 1000).unref();
  }

  /** Removes the instance lock and port file (best-effort; runs on both exit paths). */
  private cleanupInstanceFiles(): void {
    releaseServerLock(this.config.root);
    if (this.config.portFile === null) return;
    try {
      fs.rmSync(this.config.portFile, { force: true });
    } catch {
      // Best-effort: a stale port file is rewritten by the next server.
    }
  }
}

/** Exit code for "another server already owns this data root" (see lock.ts). */
const EXIT_ALREADY_RUNNING = 3;

/** Exit code for a Node below the floor (core's node-floor.ts): a plain failure. */
const EXIT_NODE_BELOW_FLOOR = 1;

/** Exit code for a data root whose layout migration stopped (layout/migrate-data-root.ts). */
const EXIT_LAYOUT_MIGRATION = 4;

/** Port announcement (PENGUIN_PORT_FILE): tmp + rename, so a polling reader never sees a partial write. */
function writePortFile(file: string, port: number): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${port}\n`);
  fs.renameSync(tmp, file);
}

// Runs on import, which is what starting this server means. It is the last line of the
// file because main() reaches PenguinServer, whose declaration has to have been evaluated
// by the time the call happens.
await main();
