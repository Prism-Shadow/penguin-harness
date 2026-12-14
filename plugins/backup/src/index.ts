/**
 * Backup & move as a plugin (the server half, `.`, PRFC-0049): the server module that backs the
 * data root up while the server runs (`BackupModule`, src/server/), and what the plugin library
 * lists for it. Its web half (`./web`, Settings › Server › Backup & move, and the desktop app's
 * restore steps) and its CLI half (`./cli`, `penguin backup`) are compiled into the Web App and
 * the CLI at build time.
 *
 * The card says `preinstall: true` (PRFC-0030): every Project lists the module, so the backup is
 * there whether or not a Project enables any other plugin. Restoring is not here: it replaces the
 * whole data root before any plugin loads, so it is a platform step (core's data-root-restore,
 * `penguin restore`, the desktop app), which works when every plugin is broken.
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
