/**
 * `penguin computer` — this plugin's client-side CLI module (`./cli`), compiled into the CLI
 * (`ShippedCommandsModule.commands`). Runs in the CLI process and calls the server's
 * `/api/projects/:projectId/computer-use/run` HTTP API.
 */
import { Bind, Component } from "@prismshadow/penguin-core/plugin";
import type { CliCommandCode, CliCommandSummary, CliModule } from "@prismshadow/penguin-core/cli";
import type { CliHostMessages } from "@prismshadow/penguin-library-cli";
import table from "../../cli-ifaces.json" with { type: "json" };
import { computerCliCommand } from "./computer.js";

@Component({
  contributes: {
    "ShippedCommandsModule.commands": [
      {
        id: "computer-use.command",
        key: "computer",
        summary: {
          en: "Operate desktop apps through their accessibility trees (agent-desktop)",
          zh: "经无障碍树操作桌面应用（agent-desktop）",
        } satisfies CliCommandSummary,
      },
    ],
  },
})
export class ComputerUseCliCommand {
  @Bind("computer-use.command") command!: CliCommandCode<CliHostMessages>;

  setup() {
    this.command = computerCliCommand();
  }
}

const computerUseCliModule = {
  modules: [ComputerUseCliCommand],
  ifaces: table,
} satisfies CliModule;

export default computerUseCliModule;
