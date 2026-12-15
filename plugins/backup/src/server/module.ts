/**
 * The backup plugin's server module: the routes of Settings › Server › Backup & move
 * (`/api/admin/backup`), and the work the server does once after a restore.
 *
 * - `/restore*` (./restore-routes.ts): the last restore's report, what the server still holds at
 *   boot, and the data roots a restore moved aside.
 * - The plugins a restore onto another system or architecture carried are installed again in
 *   the background as the module comes up (./reinstall.ts), once per report.
 *
 * It reaches the host only through the plugin face (`@prismshadow/penguin-server/plugin`):
 * - the data root (`Paths`) and the time (`Clock`);
 * - the start holds (`StartHolds`), which a restore writes into web.db and the page releases;
 * - the plugin installer (`PluginPackages`) and the App's re-assembly (`Reassembly`);
 * - the process log (`Log`).
 *
 * Restoring itself is not here: it replaces the whole data root while no server runs, so it is
 * the plugin's CLI half (`penguin backup restore`).
 */
import { Bind, Module, Use } from "@prismshadow/penguin-core/plugin";
import { Hono } from "hono";
import type {
  AppEnv,
  Clock,
  Log,
  Paths,
  PluginPackages,
  Reassembly,
  StartHolds,
} from "@prismshadow/penguin-server/plugin";
import { AsideSizes } from "./aside-folders.js";
import { reinstallRestoredPlugins } from "./reinstall.js";
import { restoreRoutes } from "./restore-routes.js";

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
  @Use() private readonly paths!: Paths;
  @Use() private readonly clock!: Clock;
  @Use() private readonly log!: Log;
  @Use() private readonly startHolds!: StartHolds;
  @Use() private readonly packages!: PluginPackages;
  @Use() private readonly reassembly!: Reassembly;
  @Bind("BackupModule.routes") routes!: Hono<AppEnv>;

  setup() {
    const root = this.paths.root;
    const log = (line: string) => this.log.line(line);
    const app = new Hono<AppEnv>();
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
      log(
        `[backup] backup_reinstall_failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }
}
