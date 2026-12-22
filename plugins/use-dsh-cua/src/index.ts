import { Component } from "@prismshadow/penguin-core/plugin";
import type { Plugin } from "@prismshadow/penguin-core/plugin";

@Component({
  contributes: {
    "PluginLibraryModule.docs": [{ id: "use-dsh-cua.docs", path: "docs" }],
    "PluginLibraryModule.cards": [
      {
        id: "use-dsh-cua.card",
        title: "DSH Computer Use",
        titleZh: "DSH 电脑操作",
        descriptionZh:
          "让 DeepSeek Harness 在后台读取和操作桌面应用。需要在 Mac 或 Windows 11 电脑上安装 Node.js 24 及以上版本和 dsh 命令，并在该机上逐个授权应用。",
        shortDescription: "Use Mac and Windows apps in the background.",
        shortDescriptionZh: "在后台操作 Mac 和 Windows 应用。",
        category: "office-productivity",
        preinstall: false,
        icon: "icon.svg",
        colorIcon: "color-icon.svg",
        references: ["https://deepseek-harness.github.io/deepseek-harness/guide/computer-use-mcp"],
        quickStart: {
          prompt:
            "Use DSH to read the Calculator display in the background. If Calculator is closed, stop. Leave my mouse and keyboard alone.",
          promptZh:
            "用 DSH 在后台读取计算器当前显示的数字。如果计算器没打开就停下，不要动我的鼠标和键盘。",
          skills: ["dsh-computer-use"],
        },
      },
    ],
    "PluginLibraryModule.skills": [
      { id: "use-dsh-cua.skill", name: "dsh-computer-use", path: "skills/dsh-computer-use" },
    ],
    "PluginLibraryModule.mcpServers": [
      {
        id: "use-dsh-cua.mcp",
        name: "dsh_cua",
        config: {
          command: "node",
          args: ["${PLUGIN_ROOT}/mcp/bridge.mjs"],
          cwd: "${PLUGIN_ROOT}",
          permission: "rw",
          connectTimeoutMs: 120000,
          timeoutMs: 600000,
          maxOutputLength: 100000,
        },
      },
    ],
  },
})
export class DshComputerUsePlugin {}

export default { modules: [DshComputerUsePlugin] } satisfies Plugin;
