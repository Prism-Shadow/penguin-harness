/**
 * Backup & move's web half: its page of the Settings dialog (Server › Backup & move, last in the
 * group), contributed through the app's slot. Its copy is its own (strings.ts).
 *
 * It is the backup plugin's, and drawn only while the plugin's server module (`BackupModule` on
 * the server, src/server/module.ts) runs (`WebAppModule.serverModules`).
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import { backupSettingsPage } from "./settings-page";

@Module({
  contributes: {
    "WebAppModule.serverModules": [{ id: "backup.server", module: "BackupModule" }],
    "SettingsModule.sections": [
      {
        id: "backup.settings",
        key: "backup",
        group: "server",
        visibility: "admin",
        // The data as a whole; Archived chats has the archive box, Storage the hard drive.
        icon: "database",
        // After Users (170): the last page of the group.
        order: 180,
        // Settings › Backup & move, a category of its own while this plugin is installed.
        category: "backup",
      },
    ],
  },
})
export class BackupWebModule {
  @Bind("backup.settings") settingsPage = backupSettingsPage;
}
