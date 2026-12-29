/**
 * The storage plugin's web half: its two parts of Settings › Storage & backup and the reviews under
 * the first (settings-page.ts), contributed through the app's slot. Its copy is its own (strings.ts).
 *
 * It is the storage plugin's, and drawn only while the plugin's server module (`StorageModule`
 * on the server, src/server/module.ts) runs: an administrator can stop it, and a server whose
 * Projects all left it out does not run it (`WebAppModule.serverModules`).
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import { storageByProjectPage, storageSettingsPage } from "./settings-page";

@Module({
  contributes: {
    "WebAppModule.serverModules": [{ id: "storage.server", module: "StorageModule" }],
    "SettingsModule.sections": [
      {
        id: "storage.settings",
        key: "storage",
        group: "personal",
        visibility: "everyone",
        icon: "hardDrive",
        // After Archived chats (50), before Account (60).
        order: 55,
        category: "conversations",
      },
      {
        // What each Project and folder takes: the page places it apart from the first part.
        id: "storage.settings-by-project",
        key: "storageByProject",
        group: "personal",
        visibility: "everyone",
        icon: "hardDrive",
        order: 56,
        category: "conversations",
      },
    ],
  },
})
export class StorageWebModule {
  @Bind("storage.settings") settingsPage = storageSettingsPage;
  @Bind("storage.settings-by-project") byProjectPage = storageByProjectPage;
}
