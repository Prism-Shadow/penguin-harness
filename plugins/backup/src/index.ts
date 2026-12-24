/**
 * The backup plugin (its card: Backup, 备份). The server half (`.`): the server module behind
 * Settings › Server › Backup & move (`BackupModule`, src/server/), and its card — what the plugin
 * index lists it by on every page that names it (the library lists no plugin without a Skill).
 *
 * A backup is a download of one part — the Projects' configs, the plugin list, the Agents' States,
 * the conversations — or of all four in one file. A restore is replayed by the client (the page's
 * restore dialog, `penguin backup restore`) through the module's routes and the host's own, part
 * by part (src/restore-driver.ts). The web half (`./web`) and the CLI half (`./cli`) are compiled
 * into the Web App and the CLI at build time; this file names neither.
 *
 * The card says `preinstall: true` (PRFC-0030): every Project lists the module, so the page is
 * there whether or not a Project enables any other plugin.
 */
import { Component } from "@prismshadow/penguin-core/plugin";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { BackupModule } from "./server/module.js";

/**
 * Everything this plugin carries, declared for the plugin library: data only, which `build`
 * writes into `ifaces.json`.
 */
@Component({
  contributes: {
    "PluginLibraryModule.docs": [{ id: "backup.docs", path: "docs" }],
    "DocsModule.entries": [{ id: "backup.server.docs", path: "docs" }],
    "PluginLibraryModule.cards": [
      {
        id: "backup.card",
        title: "Backup",
        titleZh: "备份",
        descriptionZh:
          "分别备份 Project 的模型与设置、插件列表、Agent State 和对话记录，或一次备份全部，并在本机或另一台电脑上逐项恢复。备份中不含任何密钥。见 设置 › 存储与备份 与 penguin backup。",
        shortDescription:
          "Back up Projects, the plugin list, Agents and conversations, and restore them elsewhere.",
        shortDescriptionZh: "备份 Project、插件列表、Agent 与对话，并在别处恢复。",
        category: "office-productivity",
        icon: "icon.svg",
        preinstall: true,
      },
    ],
  },
})
export class BackupPlugin {}

export default { modules: [BackupPlugin, BackupModule] } satisfies Plugin;
