/**
 * `penguin backup` — the plugin's CLI half (`./cli`), the CLI module the CLI's build compiles in
 * (rfcs/PRFC-0024-cli-modules.md, "Shipped plugins' CLI modules"). One `@Component` contributes the
 * command to the CLI's `ShippedCommandsModule.commands`; the default export hands the CLI the
 * class, the table it boots against (`cli-ifaces.json`) and the command's own message group.
 *
 * `penguin backup restore` is a subcommand of the same command: compiled in, it needs no server
 * and no plugin loader, so it restores a fresh data root and works when the backup module is
 * turned off. It is the command's one shell step (`shellStep`): the desktop app runs it for the
 * page's restore steps, and nothing else of `penguin backup`.
 */
import { Bind, Component } from "@prismshadow/penguin-core/plugin";
import type {
  CliCommandCode,
  CliCommandProgram,
  CliCommandSummary,
  CliModule,
} from "@prismshadow/penguin-core/cli";
import type { Command } from "commander";
import table from "../../cli-ifaces.json" with { type: "json" };
import { registerBackupCommand } from "./backup.js";
import { backupEn, backupZh, type BackupMessages } from "./backup.messages.js";
import { restoreEn, restoreZh } from "./restore.messages.js";

/** The node the host located for a key, typed with this package's commander. */
const node = (command: CliCommandProgram): Command => command as Command;

/** `penguin backup`. */
@Component({
  contributes: {
    "ShippedCommandsModule.commands": [
      {
        id: "backup.cli",
        key: "backup",
        summary: {
          en: "Back up this whole data root into one file, and restore one here or on another computer",
          zh: "把整个数据根目录备份成一个文件，或在本机、另一台电脑上从备份恢复",
        } satisfies CliCommandSummary,
        shellStep: ["restore"],
      },
    ],
  },
})
export class BackupCommand {
  @Bind("backup.cli") command!: CliCommandCode<BackupMessages>;
  setup() {
    this.command = {
      register: (command, ctx) => {
        registerBackupCommand(node(command), ctx.messages, ctx.shellStep);
      },
    };
  }
}

/** The backup CLI module: the command class, the table it is booted against, its messages. */
const backupCliModule = {
  modules: [BackupCommand],
  ifaces: table,
  messages: { en: { ...backupEn, ...restoreEn }, zh: { ...backupZh, ...restoreZh } },
} satisfies CliModule;

export default backupCliModule;

export { backupEn, backupZh, type BackupMessages } from "./backup.messages.js";
