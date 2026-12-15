/**
 * Backup & move's web half: its page of the Settings dialog (Server › Backup & move, last in the
 * group) and two layers — one draws the desktop app's restore steps and first-run notice
 * (restore-layer.tsx), the other asks for a system notification when automatic backups keep
 * failing (failure-notifier.tsx) — contributed through the app's slots. Its copy is its own
 * (strings.ts).
 *
 * It is the backup plugin's, and drawn only while the plugin's server module (`BackupModule` on
 * the server, src/server/module.ts) runs (`WebAppModule.serverModules`).
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import { ScheduleFailureNotifier } from "./failure-notifier";
import { RestoreLayer } from "./restore-layer";
import { backupSettingsPage } from "./settings-page";

@Module({
  contributes: {
    "WebAppModule.serverModules": [{ id: "backup.server", module: "BackupModule" }],
    // Beside the other overlays (the built-in browser's is 30); the dock's scope (50) stays last.
    "WebAppModule.layers": [
      { id: "backup.restore", order: 35 },
      // Draws nothing: it only listens, in every window, the browser's included.
      { id: "backup.failures", order: 36 },
    ],
    "SettingsModule.sections": [
      {
        id: "backup.settings",
        key: "backup",
        group: "server",
        visibility: "admin",
        // The data root as a whole; Archived chats has the archive box, Storage the hard drive.
        icon: "database",
        // After Users (170): the last page of the group.
        order: 180,
      },
    ],
  },
})
export class BackupWebModule {
  @Bind("backup.settings") settingsPage = backupSettingsPage;
  @Bind("backup.restore") layer = RestoreLayer;
  @Bind("backup.failures") failures = ScheduleFailureNotifier;
}
