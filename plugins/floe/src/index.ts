/**
 * Floe as a plugin (the server half, `.`): what the plugin library lists for it, and the module
 * whose presence turns the web half on. The language itself is `@prismshadow/floe`; the web half
 * (`./web`) is compiled into the Web App at build time.
 */
import { Component } from "@prismshadow/penguin-core/plugin";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { FloeModule } from "./server/module.js";

@Component({
  contributes: {
    "PluginLibraryModule.docs": [{ id: "floe.docs", path: "docs" }],
    "PluginLibraryModule.cards": [
      {
        id: "floe.card",
        title: "Floe",
        titleZh: "浮冰",
        descriptionZh:
          "让回复直接带上原生界面：关键数字、图表、步骤、表单和小计算器。智能体用几行标签写出，Web App 按当前主题绘制，命令行和消息渠道显示为可读文本。",
        shortDescription: "Replies with native figures, charts, steps, forms and calculators.",
        shortDescriptionZh: "让回复带上原生的数字、图表、步骤、表单和计算器。",
        category: "office-productivity",
        icon: "icon.svg",
        preinstall: true,
        defaultInstall: true,
        quickStart: {
          prompt:
            "I put $500 a month into savings at 4% a year. Show how it grows over 20 years and let me change the amount.",
          promptZh: "我每月存 3000 元，年利率 2.5%。展示 20 年里怎么增长，并让我能调整每月金额。",
          skills: ["floe"],
        },
      },
    ],
    "PluginLibraryModule.skills": [{ id: "floe.skill.floe", name: "floe", path: "skills/floe" }],
  },
})
export class FloePlugin {}

export default { modules: [FloePlugin, FloeModule] } satisfies Plugin;
