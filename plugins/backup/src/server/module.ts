/**
 * The backup plugin's server module: the routes of Settings › Server › Backup & move
 * (`/api/admin/backup`), and the work the server does once after a restore.
 *
 * - The backup (./routes.ts): what it would hold, one backup at a time with its progress, the
 *   file shown or downloaded, the first-run notice's state.
 * - `/restore*` (./restore-routes.ts): the last restore's report, what the server still holds at
 *   boot, and the data roots a restore moved aside.
 * - The plugins a restore onto another system or architecture carried are installed again in
 *   the background as the module comes up (./reinstall.ts), once per report.
 *
 * It reaches the host only through the plugin face (`@prismshadow/penguin-server/plugin`), bundled
 * into the plugin's dist (tsup.config.ts):
 * - the data root's layout (`DataLayout`), which is the archive's `BackupLayout`, its root
 *   (`Paths`) and web.db's path (`Config`), so every path follows the host's helpers;
 * - the plugins' settings declarations (`PluginConfig`), which say which plugin settings are
 *   secrets the backup must take out and encrypt;
 * - the running Sessions (`Sessions`), recorded in the backup as possibly incomplete;
 * - the server's settings (`Settings`), which remember the folder the last backup went into and
 *   whether the first-run notice was dismissed, and hold automatic backups' settings and record
 *   (./schedule-store.ts);
 * - the user channel (`Channels`), on which every admin's page follows a backup;
 * - the Projects' names, the file manager (`FileReveal`) and the time (`Clock`);
 * - the start holds (`StartHolds`), which a restore writes into web.db and the page releases;
 * - the plugin installer (`PluginPackages`) and the App's re-assembly (`Reassembly`);
 * - the process log (`Log`).
 *
 * Automatic backups run here too (./scheduler.ts), as jobs of the same one-at-a-time queue. They
 * do not read the start holds: a restore's pause leaves them running.
 *
 * Restoring itself is not here: it replaces the whole data root while no server runs, so it is
 * the plugin's CLI half (`penguin backup restore`), which the desktop app runs for the page.
 */
import pkg from "../../package.json" with { type: "json" };
import { Bind, Module, Use } from "@prismshadow/penguin-core/plugin";
import type { ClassCtx } from "@prismshadow/penguin-core/plugin";
import type { Hono } from "hono";
import { ensureInstallId, userChannelKey } from "@prismshadow/penguin-server/plugin";
import type {
  AppEnv,
  Channels,
  Clock,
  Config,
  DataLayout,
  FileReveal,
  Log,
  Paths,
  PluginConfig,
  PluginPackages,
  ProjectConfigStore,
  Reassembly,
  Sessions,
  Settings,
  StartHolds,
  Users,
} from "@prismshadow/penguin-server/plugin";
import type { BackupJobEvent, BackupScheduleEvent } from "../types.js";
import { AsideSizes } from "./aside-folders.js";
import { holdsNoConversation } from "./first-run.js";
import { LAST_FOLDER_KEY, proposedFolder, rememberFolder } from "./folders.js";
import { BackupJobs } from "./jobs.js";
import { BackupMeasurer } from "./measure.js";
import { reinstallRestoredPlugins } from "./reinstall.js";
import { restoreRoutes } from "./restore-routes.js";
import { backupRoutes } from "./routes.js";
import { BackupScheduler } from "./scheduler.js";

/**
 * The app's version, written into a backup's manifest: the plugin's own, since a preinstalled
 * plugin is released with the app at its version (release prep bumps both). Core's `VERSION`
 * would bundle the whole of core into this module.
 */
const APP_VERSION = pkg.version;

/** Sizes measured once per process: a re-assembled App keeps what the last one measured. */
const asideSizes = new AsideSizes();

@Module({
  contributes: {
    "HttpModule.routes": [
      {
        id: "BackupModule.routes",
        prefix: "/api/admin/backup",
        auth: "user",
        order: 277,
      },
    ],
  },
})
export class BackupModule {
  @Use() private readonly layout!: DataLayout;
  @Use() private readonly paths!: Paths;
  @Use() private readonly config!: Config;
  @Use() private readonly clock!: Clock;
  @Use() private readonly log!: Log;
  @Use() private readonly channels!: Channels;
  @Use() private readonly users!: Users;
  @Use() private readonly settings!: Settings;
  @Use() private readonly pluginConfig!: PluginConfig;
  @Use() private readonly sessions!: Sessions;
  @Use() private readonly projectConfig!: ProjectConfigStore;
  @Use() private readonly fileReveal!: FileReveal;
  @Use() private readonly startHolds!: StartHolds;
  @Use() private readonly packages!: PluginPackages;
  @Use() private readonly reassembly!: Reassembly;
  @Bind("BackupModule.routes") routes!: Hono<AppEnv>;

  setup(ctx: ClassCtx) {
    const layout = this.layout;
    const root = this.paths.root;
    const log = (line: string) => this.log.line(line);
    const pluginConfig = this.pluginConfig;
    const pluginSecretFields = (group: string) =>
      Object.entries(pluginConfig.schema(group)?.properties ?? {})
        .filter(([, field]) => field.type === "secret")
        .map(([name]) => name);
    const channels = this.channels;
    const users = this.users;
    // Runs in the backup's own progress as well as in requests, so it never throws.
    const publish: (event: BackupJobEvent | BackupScheduleEvent) => void = (event) => {
      try {
        for (const user of users.list()) {
          if (user.isAdmin)
            channels.peek(userChannelKey(user.userId))?.publish(event, "server_event");
        }
      } catch (err) {
        log(`[backup] a progress event could not be sent: ${String(err)}`);
      }
    };
    const settings = this.settings;
    const jobs = new BackupJobs({
      layout,
      dbPath: this.config.dbPath,
      pluginSecretFields,
      appVersion: APP_VERSION,
      installId: () => ensureInstallId(layout.root()),
      runningSessions: () => this.sessions.runningSessionIds(),
      projectName: async (projectId) => (await this.projectConfig.getName(projectId)) ?? null,
      publish: (job) => publish({ type: "backup_job", job }),
      remember: (folder) => rememberFolder(settings, folder),
      log,
    });
    ctx.effect(() => jobs.dispose());
    const scheduler = new BackupScheduler({
      settings,
      jobs,
      installId: () => ensureInstallId(layout.root()),
      proposedFolder: () => proposedFolder(settings),
      madeByHand: () => (settings.get(LAST_FOLDER_KEY) ?? "") !== "",
      publish: (status) => publish({ type: "backup_schedule", status }),
      log,
    });
    scheduler.start();
    ctx.effect(() => scheduler.dispose());
    const measurer = new BackupMeasurer({
      layout,
      dbPath: this.config.dbPath,
      pluginSecretFields,
    });
    const app = backupRoutes({
      jobs,
      measurer,
      scheduler,
      folder: () => proposedFolder(settings),
      root: () => root,
      fresh: () => holdsNoConversation(root),
      settings,
      now: () => this.clock.now(),
      fileReveal: this.fileReveal,
    });
    app.route(
      "/restore",
      restoreRoutes({
        root,
        holds: this.startHolds,
        sizes: asideSizes,
        now: () => this.clock.now(),
      }),
    );
    this.routes = app;

    const reassembly = this.reassembly;
    void reinstallRestoredPlugins({
      root,
      packages: this.packages,
      apply: () => reassembly.reassemble(),
      log,
    }).catch((err: unknown) => {
      log(`[backup] backup_reinstall_failed: ${err instanceof Error ? err.message : String(err)}`);
    });
  }
}
