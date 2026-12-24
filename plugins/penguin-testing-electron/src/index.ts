import { Component } from "@prismshadow/penguin-core/plugin";
import type { Plugin } from "@prismshadow/penguin-core/plugin";

/**
 * Everything this plugin carries, declared for the plugin library. Data only: the class has no
 * body and the package no entry point; `build` writes this literal into `ifaces.json`.
 * The driver library itself lives in `src/driver.ts` and is imported directly by test code.
 */
@Component({
  contributes: {
    "PluginLibraryModule.docs": [{ id: "penguin-testing-electron.docs", path: "docs" }],
    "DocsModule.entries": [{ id: "penguin-testing-electron.server.docs", path: "docs" }],
    "PluginLibraryModule.cards": [
      {
        id: "penguin-testing-electron.card",
        title: "Electron Testing",
        titleZh: "Electron 测试",
        descriptionZh:
          "在真实的 PenguinHarness 桌面应用里测试插件：启动你的源码或指定版本，用你的设置和密钥完成配置，装入插件，运行它的测试，最后清理干净。",
        shortDescription: "Test a plugin in the real desktop app.",
        shortDescriptionZh: "在真实的桌面应用里测试插件。",
        category: "software-development",
        icon: "icon.svg",
        quickStart: {
          prompt:
            "Launch a harness instance and run the test units of the plugin in plugins/sandbox-dsh.",
          promptZh: "起一个 harness 实例，跑 plugins/sandbox-dsh 里插件的测试单元。",
          skills: ["penguin-testing-electron"],
        },
      },
    ],
    "PluginLibraryModule.skills": [
      {
        id: "penguin-testing-electron.skill.penguin-testing-electron",
        name: "penguin-testing-electron",
        path: "skills/penguin-testing-electron",
      },
    ],
  },
})
export class PenguinTestingElectronPlugin {}

export default { modules: [PenguinTestingElectronPlugin] } satisfies Plugin;
