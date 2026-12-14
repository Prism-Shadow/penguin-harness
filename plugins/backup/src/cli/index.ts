/**
 * `penguin backup` — the plugin's CLI half (`./cli`), the CLI module the CLI's build compiles in
 * (rfcs/PRFC-0024-cli-modules.md, "Shipped plugins' CLI modules"). One `@Component` contributes the
 * command to the CLI's `ShippedCommandsModule.commands`; the default export hands the CLI the
 * class, the table it boots against (`cli-ifaces.json`) and the command's own message group.
 *
 * `penguin restore` is not here: a restore replaces the whole data root, plugins included, so it
 * is the CLI's own command (packages/cli), which works when every plugin is broken.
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
          en: "Back up this whole data root into one file, to restore here or on another computer",
          zh: "把整个数据根目录备份成一个文件，可在本机或另一台电脑上恢复",
        } satisfies CliCommandSummary,
      },
    ],
  },
})
export class BackupCommand {
  @Bind("backup.cli") command!: CliCommandCode<BackupMessages>;
  setup() {
    this.command = {
      register: (command, ctx) => {
        registerBackupCommand(node(command), ctx.messages);
      },
    };
  }
}

/** The backup CLI module: the command class, the table it is booted against, its messages. */
const backupCliModule = {
  modules: [BackupCommand],
  ifaces: table,
  messages: { en: backupEn, zh: backupZh },
} satisfies CliModule;

export default backupCliModule;

export { backupEn, backupZh, type BackupMessages } from "./backup.messages.js";
