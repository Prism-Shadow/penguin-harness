import { Bind, Component, type CommandCheck, type Plugin } from "@prismshadow/penguin-core/plugin";
import { checkCommand } from "./check.js";

@Component({
  contributes: {
    "PluginLibraryModule.docs": [{ id: "command-guard.docs", path: "docs" }],
    "DocsModule.entries": [{ id: "command-guard.server.docs", path: "docs" }],
    "PluginLibraryModule.cards": [
      {
        id: "command-guard.card",
        title: "Project Security Policy",
        titleZh: "项目安全策略",
        descriptionZh:
          "为项目安全策略提供递归删除预检规则（dryrun）。命令执行前，检查删除目标是否明确、是否覆盖整个工作区或越出工作区。",
        shortDescription: "Check for risky recursive deletions before a command runs.",
        shortDescriptionZh: "在命令执行前检查递归删除是否可能清空工作区或越界。",
        category: "utilities",
        icon: "icon.svg",
        preinstall: true,
      },
    ],
    "SessionsModule.commandChecks": [{ id: "command-guard.check", rule: "dryrun" }],
  },
})
export class CommandGuardPlugin {
  @Bind("command-guard.check") check!: CommandCheck;

  setup() {
    this.check = checkCommand;
  }
}

export default { modules: [CommandGuardPlugin] } satisfies Plugin;
