/**
 * Production product boot sequence loaded lazily by `src/index.ts` ONLY after L0 has
 * bound the HTTP listener(s) and atomically claimed `<root>/server.lock`.
 *
 * Uses regular static imports behind the single lazy boundary, preserves desktop
 * `start-progress` reporting across every step and failure path, and coordinates a single
 * ordered teardown path with L0 so `HmrHost.dispose()` runs once, DB/channels/docs settle
 * before the root lock is released, and failures during startup never leak resources.
 */
import fs from "node:fs";
import path from "node:path";
import type { Instance } from "@prismshadow/penguin-core/kernel";
import type { Hmr } from "@prismshadow/penguin-hmr";
import type { Auth } from "@prismshadow/penguin-library-auth";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { originRule } from "@prismshadow/penguin-library-http/public-origin";
import type { Errors } from "@prismshadow/penguin-library-observability";
import { loopbackHostRoles } from "@prismshadow/penguin-library-platform/preview-token";
import { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import type { Settings } from "@prismshadow/penguin-library-setting";
import { attachTerminalWebSocket } from "@prismshadow/penguin-library-terminal/ws";
import { bootAppDeps, createApp, type ServerBoot } from "./app.js";
import { carriedBody, syncCarriedImage, type SyncOutcome } from "./carried-image.js";
import { resolveServerConfig, type ServerConfig } from "./config.js";
import { liveNode } from "./hmr/live-node.js";
import { packagedPlatform, type PlatformApi, type ServerHmrHost } from "./hmr/platform.js";
import { attachUpgradeSeam, platformUpgradeDeps } from "./hmr/upgrade-seam.js";
import { clearInitialAdminPassword, renderFirstLoginNotice } from "./initial-password.js";
import type { L0 } from "./l0.js";
import { migrateDataRoot as migrateRootLayout } from "./layout/migrate-data-root.js";
import { applyProxySettings, installGlobalProxyDispatcher } from "./net/proxy.js";
import { loadPlugins } from "./plugin/loader.js";
import { docsSyncSettled } from "./services/docs-sync.js";
import { startProgress, type StartProgress } from "./start-progress.js";

/** Exit code for a data root whose layout migration stopped (layout/migrate-data-root.ts). */
const EXIT_LAYOUT_MIGRATION = 4;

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

export interface BootProductHooks {
  progress?: StartProgress;
  syncCarried?: (root: string, dir: string | null) => Promise<SyncOutcome>;
}

export async function bootProduct(
  runtime: L0,
  signals: ProductShutdownBridge,
  hooks?: BootProductHooks,
): Promise<void> {
  const server = new PenguinProduct(runtime, signals, hooks);
  await server.start();
}

class PenguinProduct {
  private pendingFirstLoginNotice = false;
  private announcedPortFile = false;
  private config!: ServerConfig;
  private progress!: StartProgress;
  private plugins: PluginHost | undefined;
  private host: ServerHmrHost | undefined;
  private deps: ServerBoot | undefined;
  private auth: (() => Auth) | undefined;
  private migration: Promise<void> | undefined;
  private carriedImageSync: Promise<void> | undefined;

  constructor(
    private readonly runtime: L0,
    private readonly signals: ProductShutdownBridge,
    private readonly hooks?: BootProductHooks,
  ) {}

  async start(): Promise<void> {
    this.signals.setShutdown((signal, exitCode) => this.shutdown(signal, exitCode));
    installGlobalProxyDispatcher();
    this.config = resolveServerConfig();
    this.config.port = this.runtime.port;
    this.progress =
      this.hooks?.progress ?? startProgress({ enabled: this.config.portFile !== null });
    this.reportListening();

    try {
      if (this.signals.isShuttingDown()) return;
      await this.migrateDataRoot();
      if (this.signals.isShuttingDown()) return;
      await this.syncCarriedImage();
      if (this.signals.isShuttingDown()) return;

      try {
        await this.runtime.activate<PlatformApi>(
          packagedPlatform,
          (instance) => this.replace(instance),
          async (host, hmr) => {
            await this.loadPlugins(host);
            const teardown = () => this.teardownProductResources();
            try {
              await this.buildDeps(hmr);
              this.applyPersistedProxy();
              await this.seedAdmin();
              return teardown;
            } catch (err) {
              try {
                host.dispose();
              } catch (disposeErr) {
                logTeardownError("failed-start host dispose", disposeErr);
              }
              await teardown();
              throw err;
            }
          },
          () => this.buildApp(),
        );
      } catch (err) {
        if (this.signals.isShuttingDown()) return;
        throw err;
      }

      if (this.signals.isShuttingDown()) return;
      this.installRuntimeErrorHandlers();
      await this.printFirstLoginNotice();
      if (this.signals.isShuttingDown()) return;
      this.announce();
    } finally {
      this.progress.done();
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
    const port = this.runtime.port;
    console.log(`penguin-server started: http://${this.appHost()}:${port}`);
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
    const sync = this.hooks?.syncCarried ?? syncCarriedImage;
    const run = (async () => {
      const outcome = await sync(this.config.root, carriedBody());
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
          break;
      }
    })();
    this.carriedImageSync = run;
    try {
      await run;
    } finally {
      this.carriedImageSync = undefined;
    }
  }

  private async migrateDataRoot(): Promise<void> {
    this.progress.step("migrate-data-root");
    let failure: unknown = null;
    const run = (async () => {
      const db = openDatabase(this.config.dbPath);
      try {
        await migrateRootLayout(this.config.root, db, (line) => console.log(line));
      } catch (err) {
        failure = err;
      } finally {
        db.close();
      }
    })();
    this.migration = run;
    try {
      await run;
    } finally {
      this.migration = undefined;
    }
    if (failure === null) return;
    const name = failure instanceof Error ? failure.name : "Error";
    console.error(`${name}: ${failure instanceof Error ? failure.message : String(failure)}`);
    if (this.signals.isShuttingDown()) return;
    this.progress.done();
    this.removePortFile();
    await this.runtime.close();
    process.exit(EXIT_LAYOUT_MIGRATION);
  }

  private async loadPlugins(host: ServerHmrHost): Promise<void> {
    this.progress.step("load-plugins");
    this.host = host;
    const plugins = new PluginHost();
    const result = await loadPlugins(this.config.root);
    for (const entry of result.loaded) {
      try {
        plugins.use(entry);
      } catch (err) {
        result.failed.set(entry.specifier, err instanceof Error ? err.message : String(err));
      }
    }
    for (const [specifier, reason] of result.failed) {
      console.error(`[plugins] skipped ${specifier}: ${reason}`);
    }
    this.plugins = plugins;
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
    for (const server of this.runtime.listeners) {
      attachTerminalWebSocket(server, this.terminalWebSocketDeps());
      attachUpgradeSeam(server, this.upgradeSeamDeps());
    }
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
    writePortFile(this.config.portFile, this.runtime.port);
    this.announcedPortFile = true;
  }

  private installRuntimeErrorHandlers(): void {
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
    const bound = this.runtime.port;
    const port = this.config.devAppPort ?? bound;
    const link = this.auth!().mintFirstLogin();
    if (link === null) return;
    const token = encodeURIComponent(link);
    console.log(
      renderFirstLoginNotice(`http://${this.appHost()}:${port}/api/auth/claim?token=${token}`),
    );
  }

  private appHost(): string {
    if (this.config.host === "0.0.0.0" || this.config.host === "::") return "localhost";
    return loopbackHostRoles(this.config.host)?.app ?? this.config.host;
  }

  private upgradeSeamDeps() {
    return platformUpgradeDeps(this.deps!.hmr, (line: string) => console.log(line));
  }

  private terminalWebSocketDeps() {
    const auth = () => this.auth!();
    return {
      hmr: this.deps!.hmr,
      ...originRule(this.deps!.config),
      get authService() {
        return auth();
      },
      desktopLink: this.deps!.desktopLink,
      log: (line: string) => console.log(line),
    };
  }

  /**
   * Idempotent teardown invoked by L0 after `HmrHost.dispose()` (and before releasing
   * `<root>/server.lock`), or on startup failure after `buildDeps()`.
   */
  private async teardownProductResources(): Promise<void> {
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
   * uncaughtException: stop start-progress heartbeats, wait for any active root migration or
   * carried-image sync, drain App runs, remove our port file, then delegate socket closing +
   * single `HmrHost.dispose()` + product DB/docs teardown + final lock release to
   * `runtime.close()` before exiting. Leaving `exitCode` undefined preserves a preset
   * `process.exitCode` (e.g. `SERVER_RESTART_EXIT_CODE` from `services/process-restart.ts`).
   */
  private async shutdown(signal: string, exitCode?: number): Promise<void> {
    this.progress?.done();
    console.log(`Received ${signal}, shutting down…`);
    if (this.migration !== undefined) {
      await this.migration.catch(() => {});
    }
    if (this.carriedImageSync !== undefined) {
      await this.carriedImageSync.catch(() => {});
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
    if (this.plugins !== undefined) {
      const plugins = this.plugins;
      this.plugins = undefined;
      try {
        await Promise.race([
          plugins.dispose(),
          new Promise<void>((resolve) => setTimeout(resolve, 5000).unref()),
        ]);
      } catch (err) {
        logTeardownError("plugin dispose", err);
      }
    }
    this.removePortFile();
    try {
      await this.runtime.close();
    } catch (err) {
      logTeardownError("l0 close", err);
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
