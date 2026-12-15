/**
 * Backup & move as a plugin (PRFC-0049). The server half (`.`): the server module behind
 * Settings › Server › Backup & move — backing the data root up while the server runs, the last
 * restore's state, and reinstalling the plugins a restore carried (`BackupModule`, src/server/) —
 * and what the plugin library lists for it. Its web half (`./web`: the page, the restore layer
 * and wizard, the first-run notice) and its CLI half (`./cli`, `penguin backup`) are compiled
 * into the Web App and the CLI at build time.
 *
 * The card says `preinstall: true` (PRFC-0030): every Project lists the module, so the backup is
 * there whether or not a Project enables any other plugin. Restoring replaces the whole data root
 * before any server or plugin loads, so it runs from the CLI half (`penguin backup restore`),
 * which the CLI compiles in and the desktop app runs as a shell step for the page.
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
        title: "Backup & move",
        titleZh: "备份与迁移",
        descriptionZh:
          "把整个安装——全部 Project、Agent、对话、设置与模型配置，密钥以口令加密——备份成一个文件，在另一台电脑上恢复原样。见 设置 › 备份与迁移 与 penguin backup。",
        shortDescription: "Back up the whole install into one file, and restore it elsewhere.",
        shortDescriptionZh: "把整个安装备份成一个文件，在别处恢复。",
        category: "office-productivity",
        icon: "icon.svg",
        preinstall: true,
      },
    ],
  },
})
export class BackupPlugin {}

export default { modules: [BackupPlugin, BackupModule] } satisfies Plugin;
