/**
 * The backup plugin's server module: Settings › Server › Backup & move's routes
 * (`/api/admin/backup`, ./routes.ts) over the archive's writer, which the plugin adds to the
 * platform tree.
 *
 * It reaches the host only through the plugin face (`@prismshadow/penguin-server/plugin`) and
 * core, both bundled into the plugin's dist (tsup.config.ts):
 * - the data root's layout (`DataLayout`), which is the archive's `BackupLayout`, and web.db's path
 *   (`Config`), so every path follows the host's helpers;
 * - the plugins' settings declarations (`PluginConfig`), which say which plugin settings are
 *   secrets the backup must take out and encrypt;
 * - the running Sessions (`Sessions`), recorded in the backup as possibly incomplete;
 * - the server's settings (`Settings`), which remember the folder the last backup went into, and
 *   hold automatic backups' settings and record (./schedule-store.ts);
 * - the user channel (`Channels`), on which every admin's page follows a backup;
 * - the Projects' names, and the file manager (`FileReveal`).
 *
 * Automatic backups run here too (./scheduler.ts), as jobs of the same one-at-a-time queue.
 *
 * Restoring is not here: it replaces the whole data root while no server runs, which is the
 * platform's (core's data-root-restore, `penguin restore`, the desktop app). The page's restore
 * report and the data roots moved aside are the host's routes (`/api/admin/restore`).
 */
import pkg from "../../package.json" with { type: "json" };
import { Bind, Module, Use } from "@prismshadow/penguin-core/plugin";
import type { ClassCtx } from "@prismshadow/penguin-core/plugin";
import type { Hono } from "hono";
import { ensureInstallId, userChannelKey } from "@prismshadow/penguin-server/plugin";
import type {
  AppEnv,
  Channels,
  Config,
  DataLayout,
  FileReveal,
  Log,
  PluginConfig,
  ProjectConfigStore,
  Sessions,
  Settings,
  Users,
} from "@prismshadow/penguin-server/plugin";
import type { BackupJobEvent, BackupScheduleEvent } from "../types.js";
import { LAST_FOLDER_KEY, proposedFolder, rememberFolder } from "./folders.js";
import { BackupJobs } from "./jobs.js";
import { BackupMeasurer } from "./measure.js";
import { backupRoutes } from "./routes.js";
import { BackupScheduler } from "./scheduler.js";

/**
 * The app's version, written into a backup's manifest: the plugin's own, since a preinstalled
 * plugin is released with the app at its version (release prep bumps both). Core's `VERSION`
 * would bundle the whole of core into this module.
 */
const APP_VERSION = pkg.version;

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
  @Use() private readonly config!: Config;
  @Use() private readonly log!: Log;
  @Use() private readonly channels!: Channels;
  @Use() private readonly users!: Users;
  @Use() private readonly settings!: Settings;
  @Use() private readonly pluginConfig!: PluginConfig;
  @Use() private readonly sessions!: Sessions;
  @Use() private readonly projectConfig!: ProjectConfigStore;
  @Use() private readonly fileReveal!: FileReveal;
  @Bind("BackupModule.routes") routes!: Hono<AppEnv>;

  setup(ctx: ClassCtx) {
    const layout = this.layout;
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
    this.routes = backupRoutes({
      jobs,
      measurer,
      scheduler,
      folder: () => proposedFolder(settings),
      root: () => layout.root(),
      fileReveal: this.fileReveal,
    });
  }
}
