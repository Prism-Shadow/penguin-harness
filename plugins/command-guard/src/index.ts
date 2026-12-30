import { Bind, Component, type CommandCheck, type Plugin } from "@prismshadow/penguin-core/plugin";
import { checkCommand } from "./check.js";

@Component({
  contributes: {
    "PluginLibraryModule.docs": [{ id: "command-guard.docs", path: "docs" }],
    "DocsModule.entries": [{ id: "command-guard.server.docs", path: "docs" }],
    "PluginLibraryModule.cards": [
      {
        id: "command-guard.card",
        title: "Command Guard",
        titleZh: "命令预检",
        descriptionZh:
          "静态检查递归删除命令。目标不明确、覆盖整个工作区或超出工作区时，请求人工审批。",
        shortDescription:
          "Ask for approval before a recursive deletion can reach outside the workspace.",
        shortDescriptionZh: "递归删除可能越出工作区时，请求人工审批。",
        category: "utilities",
        icon: "icon.svg",
        preinstall: true,
      },
    ],
    "SessionsModule.commandChecks": [{ id: "command-guard.check" }],
  },
})
export class CommandGuardPlugin {
  @Bind("command-guard.check") check!: CommandCheck;

  setup() {
    this.check = checkCommand;
  }
}

export default { modules: [CommandGuardPlugin] } satisfies Plugin;
