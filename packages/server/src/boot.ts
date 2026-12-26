/**
 * Production product boot sequence loaded lazily by `src/index.ts` ONLY after the HTTP
 * listener(s) are bound and `<root>/server.owner` + `<root>/server.lock` are claimed.
 *
 * Composes `HmrHost` and `hmrMain` directly behind the single lazy boundary, preserves
 * desktop `start-progress` reporting across every step and failure path, and routes normal
 * shutdown, `SIGTERM` during async startup, and boot failures through one ordered teardown
 * path so `HmrHost.dispose()` runs once and DB/channels/docs/plugins settle before releasing
 * root ownership.
 */
import fs from "node:fs";
import path from "node:path";
import type { Instance } from "@prismshadow/penguin-core/kernel";
import { HmrHost, blobEndpoint, hmrMain, probeEndpoint, type Hmr } from "@prismshadow/penguin-hmr";
import { Hono } from "hono";
import type { Auth } from "@prismshadow/penguin-library-auth";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { originRule } from "@prismshadow/penguin-library-http/public-origin";
import type { Errors } from "@prismshadow/penguin-library-observability";
import { loopbackHostRoles } from "@prismshadow/penguin-library-platform/preview-token";
import type { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import { loadPluginHost } from "@prismshadow/penguin-library-plugin/loader";
import type { Settings } from "@prismshadow/penguin-library-setting";
import type { SysAuthorizer } from "@prismshadow/penguin-library-sys/bootstrap";
import {
  SYS_PREFIX,
  createSysController,
  refuseSysUpgrade,
  type SysControl,
  type SysController,
} from "@prismshadow/penguin-library-sys/control";
import { attachTerminalWebSocket } from "@prismshadow/penguin-library-terminal/ws";
import { bootAppDeps, createApp, type ServerBoot } from "./app.js";
import { carriedBody, syncCarriedImage } from "./carried-image.js";
import { resolveServerConfig, type ServerConfig } from "./config.js";
import { HMR_SYS_CONTROL_RESOURCE_ID } from "./hmr/capabilities.js";
import type { BoundServer } from "./hmr/listener.js";
import { liveNode } from "./hmr/live-node.js";
import { packagedPlatform, type PlatformApi, type ServerHmrHost } from "./hmr/platform.js";
import {
  attachUpgradeSeam,
  platformUpgradeDeps,
  type UpgradeSeamDeps,
  type UpgradeSurface,
} from "./hmr/upgrade-seam.js";
import { clearInitialAdminPassword, renderFirstLoginNotice } from "./initial-password.js";
import { migrateDataRoot as migrateRootLayout } from "./layout/migrate-data-root.js";
import { applyProxySettings, installGlobalProxyDispatcher } from "./net/proxy.js";
import { ensurePluginPlatformPorts } from "./plugin/platform-ports.js";
import { docsSyncSettled } from "./services/docs-sync.js";
import type { StartProgress } from "./start-progress.js";

/** Exit code for a data root whose layout migration stopped (layout/migrate-data-root.ts). */
const EXIT_LAYOUT_MIGRATION = 4;

const SHUTTING_DOWN = Symbol("shutting-down");

export interface ProductShutdownBridge {
  setShutdown(fn: (signal: string, exitCode?: number) => Promise<void>): void;
  requestShutdown(signal: string, exitCode?: number): void;
  isShuttingDown(): boolean;
}

/** Port announcement (PENGUIN_PORT_FILE): tmp + rename, so a polling reader never sees a partial write. */
function writePortFile(file: string, port: number): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${port}\n`);
  fs.renameSync(tmp, file);
}

function logTeardownError(step: string, err: unknown): void {
  console.error(
    `[server] shutdown ${step} failed: ${err instanceof Error ? err.message : String(err)}`,
  );
}

export interface ProductBootOptions {
  sys?: {
    authorizer: SysAuthorizer;
    bare: boolean;
  };
}

export async function bootProduct(
  server: BoundServer,
  signals: ProductShutdownBridge,
  progress: StartProgress,
  options?: ProductBootOptions,
): Promise<void> {
  await new PenguinProduct(server, signals, progress, options?.sys).start();
}

class PenguinProduct {
  private pendingFirstLoginNotice = false;
  private announcedPortFile = false;
  private config!: ServerConfig;
  private plugins: PluginHost | undefined;
  private host: ServerHmrHost | undefined;
  private deps: ServerBoot | undefined;
  private auth: (() => Auth) | undefined;
  private activeStartup: Promise<void> | undefined;
  private sysControl: SysControl | undefined;
  private bareController: SysController | undefined;
  private fullBootInFlight: Promise<void> | undefined;
  private promoted = false;
  private upgradeSeamAttached = false;
  private runtimeErrorHandlersInstalled = false;

  constructor(
    private readonly server: BoundServer,
    private readonly signals: ProductShutdownBridge,
    private readonly progress: StartProgress,
    private readonly sys?: { authorizer: SysAuthorizer; bare: boolean },
  ) {}

  async start(): Promise<void> {
    if (this.signals.isShuttingDown()) return;
    this.signals.setShutdown((signal, exitCode) => this.shutdown(signal, exitCode));
    installGlobalProxyDispatcher();
    this.config = resolveServerConfig();
    this.config.port = this.server.port;
    this.reportListening();

    if (this.sys !== undefined) {
      const { authorizer, bare } = this.sys;
      this.sysControl = {
        active: true,
        canPromote: bare,
        authorize: authorizer,
        mode: () => (this.promoted ? "full" : "bare"),
        promote: () => this.promoteToFull(),
      };
    }

    try {
      if (this.sys?.bare === true) {
        this.startBareSys();
        if (this.signals.isShuttingDown()) return;
        this.announce();
        return;
      }
      if (this.signals.isShuttingDown()) return;
      await this.migrateDataRoot(true);
      if (this.signals.isShuttingDown()) return;
      await this.syncCarriedImage();
      if (this.signals.isShuttingDown()) return;
      await this.startPlatform();
      if (this.signals.isShuttingDown()) return;
      this.installRuntimeErrorHandlers();
      await this.printFirstLoginNotice();
      if (this.signals.isShuttingDown()) return;
      this.announce();
    } catch (err) {
      if (!this.signals.isShuttingDown()) {
        await this.server.close(() => this.teardown()).catch(() => {});
      }
      throw err;
    } finally {
      this.progress.done();
    }
  }

  private async runTracked(fn: () => Promise<void>): Promise<void> {
    const run = fn();
    this.activeStartup = run;
    try {
      await run;
    } finally {
      if (this.activeStartup === run) this.activeStartup = undefined;
    }
  }

  private checkOpen(): void {
    if (this.signals.isShuttingDown()) throw SHUTTING_DOWN;
  }

  private ensureHost(): ServerHmrHost {
    if (this.host !== undefined) return this.host;
    const host = new HmrHost<PlatformApi>(this.config.root, packagedPlatform);
    if (this.sysControl !== undefined) {
      host.resources.register(HMR_SYS_CONTROL_RESOURCE_ID, this.sysControl);
    }
    this.host = host;
    return host;
  }

  /**
   * Starts the minimal `--bare` TLS surface using `@prismshadow/penguin-library-sys/control`
   * (same controller `SysControlModule` wraps in Full Mode) plus bare HMR blob upload endpoints.
   */
  private startBareSys(): void {
    const host = this.ensureHost();
    const control = this.sysControl!;
    const controller = createSysController(control);
    this.bareController = controller;

    const bareApp = new Hono();
    bareApp.route(SYS_PREFIX, controller.routes);
    const bareHmr = new Hono();
    bareHmr.use("*", async (c, next) => {
      c.header("Cache-Control", "no-store");
      const check = control.authorize({
        origin: c.req.header("origin"),
        host: c.req.header("host"),
        authorization: c.req.header("authorization"),
      });
      if (!check.ok) return c.json({ error: check.code }, check.status);
      await next();
    });
    bareHmr.post("/assets/probe", (c) => probeEndpoint(host, c.req.raw));
    bareHmr.put("/blobs/:sha", (c) => blobEndpoint(host, c.req.raw));
    bareHmr.all("*", (c) => c.json({ error: "not_found" }, 404));
    bareApp.route("/api/hmr", bareHmr);
    bareApp.notFound((c) => {
      c.header("Cache-Control", "no-store");
      return c.json({ error: "not_found" }, 404);
    });

    this.attachUpgradeSeamOnce();
    this.server.serve(bareApp);
  }

  /**
   * Promotes a running `--bare` server to Full Mode in-place on the same TLS listener and
   * `HmrHost`. Pre-boot migration failures leave bare mode clean and retryable; once platform
   * boot begins, failures stay latched so callers restart rather than retrying on dirty state.
   */
  private async promoteToFull(): Promise<void> {
    if (this.signals.isShuttingDown()) throw new Error("Server is shutting down");
    if (this.promoted) return;
    if (this.fullBootInFlight !== undefined) return this.fullBootInFlight;
    let bootStarted = false;
    const run = (async () => {
      await this.migrateDataRoot(false);
      await this.syncCarriedImage();
      this.checkOpen();
      bootStarted = true;
      await this.startPlatform();
      this.checkOpen();
      this.installRuntimeErrorHandlers();
      await this.printFirstLoginNotice();
      const bare = this.bareController;
      this.bareController = undefined;
      if (bare !== undefined) void bare.dispose();
    })();
    this.fullBootInFlight = run;
    try {
      await run;
    } catch (err) {
      if (!bootStarted) {
        this.fullBootInFlight = undefined;
      } else if (this.deps !== undefined) {
        this.promoted = false;
        try {
          this.deps.hmr.dispose();
        } catch {
          // Best-effort cleanup on failed promotion.
        }
        this.deps = undefined;
      }
      throw err;
    }
  }

  private attachUpgradeSeamOnce(): void {
    if (this.upgradeSeamAttached) return;
    this.upgradeSeamAttached = true;
    const log = (line: string) => console.log(line);
    let cachedFullDeps: UpgradeSeamDeps | null = null;
    const fullDeps = (): UpgradeSeamDeps | null => {
      if (!this.promoted || this.deps === undefined) return null;
      return (cachedFullDeps ??= platformUpgradeDeps(this.deps.hmr, log));
    };
    const deps: UpgradeSeamDeps = {
      current: async (): Promise<UpgradeSurface | null> => {
        const full = fullDeps();
        if (full !== null) return full.current();
        const bare = this.bareController;
        if (bare === undefined) return null;
        return {
          upgrade(req, socket, head) {
            const path = new URL(req.url ?? "/", "https://localhost").pathname;
            if (path === SYS_PREFIX || path.startsWith(`${SYS_PREFIX}/`)) {
              bare.upgrades.upgrade(req, socket, head);
              return true;
            }
            refuseSysUpgrade(socket, 404);
            return true;
          },
        };
      },
      reserved: (pathname: string) => fullDeps()?.reserved(pathname) ?? false,
      fallback: (req, socket, head) => fullDeps()?.fallback?.(req, socket, head) ?? false,
      log,
    };
    for (const server of this.server.listeners) {
      attachUpgradeSeam(server, deps);
    }
  }

  private async startPlatform(): Promise<void> {
    const host = this.ensureHost();
    try {
      await this.runTracked(async () => {
        await hmrMain(
          host,
          (instance) => this.replace(instance),
          async (hmr) => {
            this.checkOpen();
            await this.loadPlugins(host);
            this.checkOpen();
            await this.buildDeps(hmr);
            this.checkOpen();
            this.applyPersistedProxy();
            await this.seedAdmin();
            this.checkOpen();
          },
        );
        this.checkOpen();
        const app = this.buildApp();
        this.promoted = true;
        this.server.serve(app);
      });
    } catch (err) {
      if (err === SHUTTING_DOWN || this.signals.isShuttingDown()) return;
      throw err;
    }
  }

  private recordProcessError(err: Error, code: "uncaught_exception" | "unhandled_rejection"): void {
    try {
      this.deps?.tree
        .api<Errors>("ObservabilityModule", "Errors")
        .record({ source: "process", err, code });
    } catch (recordErr) {
      console.error(
        `[server] the error above could not be recorded: ${recordErr instanceof Error ? recordErr.message : String(recordErr)}`,
      );
    }
  }

  private reportListening(): void {
    const scheme = this.server.tls ? "https" : "http";
    console.log(`penguin-server started: ${scheme}://${this.appHost()}:${this.server.port}`);
    console.log(`Data root: ${this.config.root}`);
    console.log(`SQLite: ${this.config.dbPath}`);
    console.log(`Web dist: ${this.config.webDist}`);
    if (!fs.existsSync(path.join(this.config.webDist, "index.html"))) {
      console.warn(
        `[server] Web dist has no index.html; the Web App answers 404 unless a pushed web ` +
          `version is restored. Build packages/web or point PENGUIN_WEB_DIST at a build.`,
      );
    }
  }

  private async syncCarriedImage(): Promise<void> {
    this.progress.step("sync-harness-image");
    await this.runTracked(async () => {
      const outcome = await syncCarriedImage(this.config.root, carriedBody());
      if (outcome.kind === "copied") {
        console.log(
          `[server] harness image copied into ${this.config.root}` +
            (outcome.source.revision ? ` (${outcome.source.revision})` : ""),
        );
      } else if (outcome.kind === "failed") {
        console.warn(`[server] could not copy the harness image: ${outcome.detail}`);
      }
    });
  }

  private async migrateDataRoot(exitOnFailure: boolean): Promise<void> {
    this.progress.step("migrate-data-root");
    let failure: unknown = null;
    await this.runTracked(async () => {
      const db = openDatabase(this.config.dbPath);
      try {
        await migrateRootLayout(this.config.root, db, (line) => console.log(line));
      } catch (err) {
        failure = err;
      } finally {
        db.close();
      }
    });
    if (failure === null) return;
    const name = failure instanceof Error ? failure.name : "Error";
    console.error(`${name}: ${failure instanceof Error ? failure.message : String(failure)}`);
    if (!exitOnFailure) throw failure;
    if (this.signals.isShuttingDown()) return;
    this.progress.done();
    this.removePortFile();
    await this.server.close();
    process.exit(EXIT_LAYOUT_MIGRATION);
  }

  private async loadPlugins(host: ServerHmrHost): Promise<void> {
    this.progress.step("load-plugins");
    this.host = host;
    ensurePluginPlatformPorts();
    this.plugins = await loadPluginHost(host.resources, this.config.root);
  }

  private async buildDeps(hmr: Hmr<PlatformApi>): Promise<void> {
    this.progress.step("build-platform");
    this.deps = await bootAppDeps(this.config, [], this.plugins, undefined, this.host, hmr);
    this.auth = liveNode<Auth>(this.deps, "IdentityModule", "Auth");
  }

  private replace(instance: Instance<PlatformApi>): void {
    if (this.deps !== undefined) this.deps.instance = instance;
  }

  private applyPersistedProxy(): void {
    const settings = this.deps!.tree.api<Settings>("SettingsModule", "Settings");
    applyProxySettings({
      proxyForApp: settings.getProxyForApp(),
      proxyUrl: settings.getProxyUrl(),
    });
  }

  private buildApp() {
    this.progress.step("build-app");
    const app = createApp(this.deps!);
    const log = (line: string) => console.log(line);
    const auth = () => this.auth!();
    const terminalDeps = {
      hmr: this.deps!.hmr,
      ...originRule(this.deps!.config),
      get authService() {
        return auth();
      },
      desktopLink: this.deps!.desktopLink,
      log,
    };
    for (const server of this.server.listeners) {
      attachTerminalWebSocket(server, terminalDeps);
    }
    this.attachUpgradeSeamOnce();
    return app;
  }

  private async seedAdmin(): Promise<void> {
    this.progress.step("seed-admin");
    const auth = this.auth!();
    await auth.seedAdmin();
    clearInitialAdminPassword(this.config.root);
    if (!auth.adminPasswordIsInitial()) return;
    const pinned = this.config.seedAdminPassword;
    if (pinned !== null && (await auth.adminPasswordIs(pinned))) return;
    this.pendingFirstLoginNotice = true;
  }

  private announce(): void {
    this.progress.done();
    if (this.config.portFile === null) return;
    writePortFile(this.config.portFile, this.server.port);
    this.announcedPortFile = true;
  }

  private installRuntimeErrorHandlers(): void {
    if (this.runtimeErrorHandlersInstalled) return;
    this.runtimeErrorHandlersInstalled = true;
    this.deps!.desktop.onShutdownRequest(() => this.signals.requestShutdown("desktop-shutdown"));
    process.on("uncaughtException", (err) => {
      console.error(`[server] Uncaught exception: ${err.stack ?? err.message}`);
      this.recordProcessError(err, "uncaught_exception");
      this.signals.requestShutdown("uncaughtException", 1);
    });
    process.on("unhandledRejection", (reason) => {
      const err = reason instanceof Error ? reason : new Error(String(reason));
      console.error(`[server] Unhandled promise rejection: ${err.stack ?? err.message}`);
      this.recordProcessError(err, "unhandled_rejection");
    });
  }

  private async printFirstLoginNotice(): Promise<void> {
    if (!this.pendingFirstLoginNotice) return;
    const port = this.config.devAppPort ?? this.server.port;
    const link = this.auth!().mintFirstLogin();
    if (link === null) return;
    const token = encodeURIComponent(link);
    const scheme = this.server.tls ? "https" : "http";
    console.log(
      renderFirstLoginNotice(`${scheme}://${this.appHost()}:${port}/api/auth/claim?token=${token}`),
    );
  }

  private appHost(): string {
    if (this.config.host === "0.0.0.0" || this.config.host === "::") return "localhost";
    return loopbackHostRoles(this.config.host)?.app ?? this.config.host;
  }

  /**
   * Single idempotent product teardown invoked inside `server.close(...)` after listeners close
   * and before root ownership is released: disposes `HmrHost` once first, then tears down
   * channels, docs sync, SQLite DB, and plugins.
   */
  private async teardown(): Promise<void> {
    const bare = this.bareController;
    this.bareController = undefined;
    if (bare !== undefined) {
      try {
        await bare.dispose();
      } catch (err) {
        logTeardownError("bare sys dispose", err);
      }
    }
    const host = this.host;
    this.host = undefined;
    if (host !== undefined) {
      try {
        host.dispose();
      } catch (err) {
        logTeardownError("hmr dispose", err);
      }
    }
    const deps = this.deps;
    this.deps = undefined;
    if (deps !== undefined) {
      try {
        deps.channels.dispose();
      } catch (err) {
        logTeardownError("channels dispose", err);
      }
      try {
        await Promise.race([
          docsSyncSettled(this.config.root),
          new Promise<void>((resolve) => setTimeout(resolve, 1000).unref()),
        ]);
      } catch (err) {
        logTeardownError("docs sync settle", err);
      }
      try {
        deps.db.close();
      } catch (err) {
        logTeardownError("db close", err);
      }
    }
    const plugins = this.plugins;
    this.plugins = undefined;
    if (plugins !== undefined) {
      try {
        await Promise.race([
          plugins.dispose(),
          new Promise<void>((resolve) => setTimeout(resolve, 5000).unref()),
        ]);
      } catch (err) {
        logTeardownError("plugin dispose", err);
      }
    }
  }

  /**
   * Single ordered shutdown across early signals, desktop stop, SIGINT/SIGTERM, and
   * uncaughtException: stop start-progress heartbeats, wait for any active async startup step,
   * drain App runs, remove our port file, then close sockets, tear down product resources, and
   * release root ownership before exiting. Leaving `exitCode` undefined preserves a preset
   * `process.exitCode` (e.g. `SERVER_RESTART_EXIT_CODE` from `services/process-restart.ts`).
   */
  private async shutdown(signal: string, exitCode?: number): Promise<void> {
    this.progress.done();
    console.log(`Received ${signal}, shutting down…`);
    if (this.activeStartup !== undefined) {
      await this.activeStartup.catch(() => {});
    }
    if (this.deps !== undefined) {
      try {
        await Promise.race([
          (await this.deps.hmr.ensure()).api.shutdown(),
          new Promise<void>((resolve) => setTimeout(resolve, 6000).unref()),
        ]);
      } catch (err) {
        logTeardownError("app drain", err);
      }
    }
    this.removePortFile();
    try {
      await this.server.close(() => this.teardown());
    } catch (err) {
      logTeardownError("server close", err);
    }
    process.exit(exitCode);
  }

  private removePortFile(): void {
    if (!this.announcedPortFile || this.config?.portFile == null) return;
    this.announcedPortFile = false;
    try {
      fs.rmSync(this.config.portFile, { force: true });
    } catch {
      // Best-effort: a stale port file is rewritten by the next server.
    }
  }
}
