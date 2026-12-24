/**
 * Production product boot sequence loaded lazily by `src/index.ts` ONLY after the HTTP
 * listener(s) are bound and `<root>/server.owner` + `<root>/server.lock` are claimed.
 *
 * Host-generic lifecycle: composes `HmrHost` and `hmrMain`, booting either a standalone
 * `PlatformBundle` (`standalone: true`, bare Host resources + HTTP seam + HMR static web) or
 * the full PenguinHarness product (lazily initializing SQLite/plugins/capabilities on demand
 * when a full bundle boots or promotes via `hmr.reload()`).
 */
import fs from "node:fs";
import path from "node:path";
import type { Instance } from "@prismshadow/penguin-core/kernel";
import { HmrHost, hmrMain, type Hmr, type PlatformBundle } from "@prismshadow/penguin-hmr";
import type { Auth } from "@prismshadow/penguin-library-auth";
import { openDatabase } from "@prismshadow/penguin-library-db/database";
import { originRule } from "@prismshadow/penguin-library-http/public-origin";
import type { Errors } from "@prismshadow/penguin-library-observability";
import { loopbackHostRoles } from "@prismshadow/penguin-library-platform/preview-token";
import type { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import { loadPluginHost } from "@prismshadow/penguin-library-plugin/loader";
import type { Settings } from "@prismshadow/penguin-library-setting";
import { attachTerminalWebSocket } from "@prismshadow/penguin-library-terminal/ws";
import {
  assembleServerBoot,
  createApp,
  createStandaloneApp,
  registerHostCapabilities,
  type HostCapabilities,
  type ServerBoot,
} from "./app.js";
import { carriedBody, syncCarriedImage } from "./carried-image.js";
import { resolveServerConfig, type ServerConfig } from "./config.js";
import {
  HMR_CONFIG_RESOURCE_ID,
  HMR_CONTROL_RESOURCE_ID,
  HMR_HOST_RESOURCE_ID,
} from "./hmr/capabilities.js";
import type { BoundServer } from "./hmr/listener.js";
import { liveNode } from "./hmr/live-node.js";
import { packagedPlatform, type PlatformApi, type ServerHmrHost } from "./hmr/platform.js";
import { attachUpgradeSeam, platformUpgradeDeps } from "./hmr/upgrade-seam.js";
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
  private control: Hmr<PlatformApi> | undefined;
  private fullCaps: HostCapabilities | undefined;
  private deps: ServerBoot | undefined;
  private auth: (() => Auth) | undefined;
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

    try {
      await this.syncCarriedImage();
      if (this.signals.isShuttingDown()) return;
      await this.startPlatform();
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

  /** Lazily initializes full product capabilities (DB, migrations, plugins) when a full bundle boots. */
  private async prepareForBundle(bundle: PlatformBundle): Promise<void> {
    if (bundle.standalone || this.fullCaps !== undefined) return;
    this.checkOpen();
    this.reportListening();
    await this.migrateDataRoot();
    this.checkOpen();
    await this.loadPlugins(this.host!);
    this.checkOpen();
    this.progress.step("build-platform");
    this.fullCaps = await registerHostCapabilities(
      this.config,
      this.host!,
      this.control!,
      [],
      this.plugins,
    );
  }

  private async onPlatformActive(instance: Instance<PlatformApi>): Promise<void> {
    if (this.deps !== undefined) {
      this.deps.instance = instance;
      return;
    }
    if (typeof instance.api.business !== "function" || instance.api.business() === null) {
      this.server.serve(createStandaloneApp(this.control!, this.host!, this.config.webDist));
      return;
    }
    this.checkOpen();
    this.deps = assembleServerBoot(
      this.config,
      this.host!,
      this.control!,
      this.fullCaps!,
      instance,
    );
    this.auth = liveNode<Auth>(this.deps, "IdentityModule", "Auth");
    this.applyPersistedProxy();
    await this.seedAdmin();
    this.checkOpen();
    this.server.serve(this.buildApp());
    this.installRuntimeErrorHandlers();
    await this.printFirstLoginNotice();
    this.checkOpen();
    this.announce();
  }

  private async startPlatform(): Promise<void> {
    const host = new HmrHost<PlatformApi>(
      this.config.root,
      packagedPlatform,
      (instance, bundle) =>
        bundle.standalone
          ? typeof instance.api.http === "function"
            ? null
            : "standalone platform must provide http()"
          : instance.api.business?.()
            ? null
            : "the restored platform did not provide a server application",
      (bundle) => this.prepareForBundle(bundle),
    );
    this.host = host;
    host.resources.register(HMR_CONFIG_RESOURCE_ID, this.config);
    host.resources.register(HMR_HOST_RESOURCE_ID, host);
    try {
      await this.runTracked(async () => {
        await hmrMain(
          host,
          (instance) => this.onPlatformActive(instance),
          async (hmr) => {
            this.control = hmr;
            host.resources.register(HMR_CONTROL_RESOURCE_ID, hmr);
          },
        );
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
        console.warn(`[server] could not provision the harness image: ${outcome.detail}`);
      }
    });
  }

  private async migrateDataRoot(): Promise<void> {
    this.progress.step("migrate-data-root");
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
    ensurePluginPlatformPorts();
    this.plugins = await loadPluginHost(host.resources, this.config.root);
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

  private async teardown(): Promise<void> {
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
    const caps = this.fullCaps;
    this.deps = undefined;
    this.fullCaps = undefined;
    const channels = deps?.channels ?? caps?.channels;
    const db = deps?.db ?? caps?.db;
    if (channels !== undefined) {
      try {
        channels.dispose();
      } catch (err) {
        logTeardownError("channels dispose", err);
      }
    }
    if (deps !== undefined) {
      try {
        await Promise.race([
          docsSyncSettled(this.config.root),
          new Promise<void>((resolve) => setTimeout(resolve, 1000).unref()),
        ]);
      } catch (err) {
        logTeardownError("docs sync settle", err);
      }
    }
    if (db !== undefined) {
      try {
        db.close();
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
