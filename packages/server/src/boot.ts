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
import { HmrHost, hmrMain, type Hmr } from "@prismshadow/penguin-hmr";
import { readManifest } from "@prismshadow/penguin-hmr/manifest";
import type { Auth } from "@prismshadow/penguin-library-auth";
import { openExistingDatabase } from "@prismshadow/penguin-library-db";
import { originRule } from "@prismshadow/penguin-library-http/public-origin";
import type { Errors } from "@prismshadow/penguin-library-observability";
import { loopbackHostRoles } from "@prismshadow/penguin-library-platform/preview-token";
import type { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import { loadRootPluginHost } from "@prismshadow/penguin-library-plugin/loader";
import { readPluginsLock } from "@prismshadow/penguin-library-plugin/plugins-lock";
import type { Settings } from "@prismshadow/penguin-library-setting";
import { attachTerminalWebSocket } from "@prismshadow/penguin-library-terminal/ws";
import { bootAppDeps, createApp, defaultAppPluginsDir, type ServerBoot } from "./app.js";
import { carriedBody, syncCarriedImage } from "./carried-image.js";
import { resolveServerConfig, type ServerConfig } from "./config.js";
import type { BoundServer } from "./hmr/listener.js";
import { liveNode } from "./hmr/live-node.js";
import {
  packagedPlatform,
  PlatformIface,
  platformImpl,
  readAppPluginNames,
  type PlatformApi,
  type ServerHmrHost,
} from "./hmr/platform.js";
import type { ReassemblyChange } from "./hmr/capabilities.js";
import { prepareManifestInstall, type PreparedManifestInstall } from "./install/run.js";
import { attachUpgradeSeam, platformUpgradeDeps } from "./hmr/upgrade-seam.js";
import { clearInitialAdminPassword, renderFirstLoginNotice } from "./initial-password.js";
import { migrateDataRoot as migrateRootLayout } from "./layout/migrate-data-root.js";
import { applyProxySettings, installGlobalProxyDispatcher } from "./net/proxy.js";
import { ensurePluginPlatformPorts } from "./plugin/platform-ports.js";
import { registerPlatformHostSharedModules } from "./hmr/host-shared.js";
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

export async function bootProduct(
  server: BoundServer,
  signals: ProductShutdownBridge,
  progress: StartProgress,
): Promise<void> {
  await new PenguinProduct(server, signals, progress).start();
}

class PenguinProduct {
  private pendingFirstLoginNotice = false;
  private announcedPortFile = false;
  private config!: ServerConfig;
  private plugins: PluginHost | undefined;
  private host: ServerHmrHost | undefined;
  private deps: ServerBoot | undefined;
  private auth: (() => Auth) | undefined;
  private manifestInstall: PreparedManifestInstall | undefined;
  private installedDir: string | undefined;
  private reassemble: ((change?: ReassemblyChange) => Promise<boolean>) | undefined;
  private activeStartup: Promise<void> | undefined;

  constructor(
    private readonly server: BoundServer,
    private readonly signals: ProductShutdownBridge,
    private readonly progress: StartProgress,
  ) {}

  async start(): Promise<void> {
    if (this.signals.isShuttingDown()) return;
    this.signals.setShutdown((signal, exitCode) => this.shutdown(signal, exitCode));
    installGlobalProxyDispatcher();
    this.config = resolveServerConfig();
    this.config.port = this.server.port;
    this.reportListening();

    try {
      if (this.signals.isShuttingDown()) return;
      await this.migrateDataRoot();
      if (this.signals.isShuttingDown()) return;
      await this.prepareManifest();
      this.reportWebDist();
      if (this.signals.isShuttingDown()) return;
      await this.syncCarriedImage();
      if (this.signals.isShuttingDown()) return;
      await this.startPlatform();
      if (this.signals.isShuttingDown()) return;
      this.installRuntimeErrorHandlers();
      await this.printFirstLoginNotice();
      if (this.signals.isShuttingDown()) return;
      this.announce();
      this.startManifestInstall();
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

  private async prepareManifest(): Promise<void> {
    const installDir = path.join(this.config.root, "install");
    const hasInstalledManifest =
      fs
        .statSync(path.join(installDir, "installed-manifest.json"), { throwIfNoEntry: false })
        ?.isFile() === true;
    const manifestPath = process.env.PENGUIN_RELEASE_MANIFEST?.trim();
    const harnessManifest = path.join(this.config.root, "hmr", "harness.json");
    if (fs.existsSync(harnessManifest)) {
      if (manifestPath) {
        console.warn(
          `[server] existing hmr/harness.json found in ${this.config.root}; skipping PENGUIN_RELEASE_MANIFEST (${path.resolve(manifestPath)}) and continuing with the existing Home`,
        );
      }
      // Keep the manifest-installed app-plugins/ directory wired when a stripped host (e.g.
      // --pack-host) reopens after an HMR push wrote hmr/harness.json.
      if (hasInstalledManifest) {
        this.installedDir = installDir;
        this.config.webDist = path.join(installDir, "web-dist");
      }
      return;
    }
    if (!manifestPath) {
      if (hasInstalledManifest) {
        this.installedDir = installDir;
        this.config.webDist = path.join(installDir, "web-dist");
      }
      return;
    }
    const resolvedManifest = path.resolve(manifestPath);
    if (hasInstalledManifest && !fs.existsSync(resolvedManifest)) {
      console.warn(
        `[server] existing install/installed-manifest.json found in ${this.config.root}; skipping PENGUIN_RELEASE_MANIFEST (${resolvedManifest}) because the file is absent and continuing with the existing Home`,
      );
      this.installedDir = installDir;
      this.config.webDist = path.join(installDir, "web-dist");
      return;
    }
    const registry = process.env.PENGUIN_RELEASE_REGISTRY?.trim();
    if (!registry) {
      throw new Error("PENGUIN_RELEASE_REGISTRY is required when PENGUIN_RELEASE_MANIFEST is set");
    }
    await this.runTracked(async () => {
      const prepared = await prepareManifestInstall({
        manifestPath: resolvedManifest,
        registry,
        homeDir: this.config.root,
        installDir,
      });
      this.manifestInstall = prepared;
      this.config.webDist = prepared.webDistDir;
    });
  }

  private startManifestInstall(): void {
    if (this.manifestInstall === undefined || !this.manifestInstall.needsInstall) return;
    if (this.reassemble === undefined) {
      throw new Error("Harness reassemble handle not available for manifest promotion");
    }
    this.manifestInstall.start(this.reassemble);
  }

  private async startPlatform(): Promise<void> {
    const bundle = this.manifestInstall?.needsInstall
      ? {
          ...packagedPlatform,
          iface: PlatformIface,
          impl: {
            create: (
              ctx: Parameters<typeof platformImpl.create>[0],
              context: Parameters<typeof platformImpl.create>[1],
              children: Parameters<typeof platformImpl.create>[2],
            ) =>
              platformImpl.create(ctx, context, children, (r) => {
                this.reassemble = (change) => r(change);
              }),
          },
        }
      : packagedPlatform;
    const host = new HmrHost<PlatformApi>(this.config.root, bundle);
    this.host = host;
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
        this.server.serve(this.buildApp());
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
    console.log(`penguin-server started: http://${this.appHost()}:${this.server.port}`);
    console.log(`Data root: ${this.config.root}`);
    console.log(`SQLite: ${this.config.dbPath}`);
  }

  private reportWebDist(): void {
    console.log(`Web dist: ${this.config.webDist}`);
    if (
      !this.manifestInstall?.needsInstall &&
      !fs.existsSync(path.join(this.config.webDist, "index.html"))
    ) {
      console.warn(
        `[server] Web dist has no index.html; the Web App answers 404 unless a pushed web ` +
          `version is restored. Build packages/web or point PENGUIN_WEB_DIST at a build.`,
      );
    }
  }

  private async syncCarriedImage(): Promise<void> {
    if (this.manifestInstall !== undefined || this.installedDir !== undefined) return;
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

  private async migrateDataRoot(): Promise<void> {
    this.progress.step("migrate-data-root");
    let failure: unknown = null;
    await this.runTracked(async () => {
      const db = fs.existsSync(this.config.dbPath)
        ? openExistingDatabase(this.config.dbPath)
        : undefined;
      try {
        await migrateRootLayout(this.config.root, db, (line) => console.log(line));
      } catch (err) {
        failure = err;
      } finally {
        db?.close();
      }
    });
    if (failure === null) return;
    const name = failure instanceof Error ? failure.name : "Error";
    console.error(`${name}: ${failure instanceof Error ? failure.message : String(failure)}`);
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
    // Skip pre-loading when a pushed platform is committed in harness.json or when first-launch /
    // delta manifest installation is booting CorePlatformModule first.
    const manifest = await readManifest(this.config.root);
    if (manifest?.platform !== undefined || this.manifestInstall?.needsInstall) return;
    registerPlatformHostSharedModules();
    const lock = await readPluginsLock(this.config.root);
    if (lock !== null) {
      const activeAppPluginsDir =
        this.manifestInstall?.appPluginsDir ??
        (this.installedDir !== undefined
          ? path.join(this.installedDir, "app-plugins")
          : defaultAppPluginsDir());
      let requiredSet: ReadonlySet<string> = new Set();
      try {
        requiredSet = new Set(readAppPluginNames(activeAppPluginsDir));
      } catch {
        // Fallback when running without staged app-plugins.
      }
      const optional = lock.plugins.map((p) => p.name).filter((name) => !requiredSet.has(name));
      if (optional.length > 0) {
        this.plugins = await loadRootPluginHost(host.resources, this.config.root, optional);
      }
    }
  }

  private async buildDeps(hmr: Hmr<PlatformApi>): Promise<void> {
    this.progress.step("build-platform");
    this.deps = await bootAppDeps(
      this.config,
      [],
      this.plugins,
      undefined,
      this.host,
      hmr,
      this.manifestInstall?.appPluginsDir ??
        (this.installedDir !== undefined ? path.join(this.installedDir, "app-plugins") : undefined),
      this.manifestInstall?.appPluginsOptions ??
        (this.installedDir !== undefined
          ? { required: readAppPluginNames(path.join(this.installedDir, "app-plugins")) }
          : undefined),
    );
    this.auth = liveNode<Auth>(this.deps, "IdentityModule", "Auth");
  }

  private replace(instance: Instance<PlatformApi>): void {
    if (this.deps !== undefined) this.deps.instance = instance;
  }

  private applyPersistedProxy(): void {
    let settings: Settings;
    try {
      settings = this.deps!.tree.api<Settings>("SettingsModule", "Settings");
    } catch {
      return;
    }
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
    const upgradeDeps = platformUpgradeDeps(this.deps!.hmr, log);
    for (const server of this.server.listeners) {
      attachTerminalWebSocket(server, terminalDeps);
      attachUpgradeSeam(server, upgradeDeps);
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
    writePortFile(this.config.portFile, this.server.port);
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
    const port = this.config.devAppPort ?? this.server.port;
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

  /**
   * Single idempotent product teardown invoked inside `server.close(...)` after listeners close
   * and before root ownership is released: disposes `HmrHost` once first, then tears down
   * channels, docs sync, SQLite DB, and plugins.
   */
  private async teardown(): Promise<void> {
    const installer = this.manifestInstall;
    this.manifestInstall = undefined;
    if (installer !== undefined) {
      installer.close();
      await Promise.race([
        installer.completed,
        new Promise<void>((resolve) => setTimeout(resolve, 5000).unref()),
      ]);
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
    if (this.manifestInstall !== undefined) {
      this.manifestInstall.close();
      await Promise.race([
        this.manifestInstall.completed,
        new Promise<void>((resolve) => setTimeout(resolve, 5000).unref()),
      ]);
    }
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
