import { Component } from "@prismshadow/penguin-core/plugin";
import type { Plugin } from "@prismshadow/penguin-core/plugin";

/**
 * Everything this plugin carries, declared for the plugin library. Data only: the class has no
 * body and the package no entry point; `build` writes this literal into `ifaces.json`.
 */
@Component({
  contributes: {
    "PluginLibraryModule.cards": [
      {
        id: "rsi-experiment-workbench.card",
        title: "RSI Experiment Workbench",
        titleZh: "RSI 实验工作台",
        descriptionZh:
          "连接独立 L3 RSI Server（/console/v1）的 Skill 进化实验工作台：支持本机一键自动连通、已安装 Skill 选择、会话提取 Benchmark、四阶段进化编排、Ed25519 证明校验与 Skill 写回/回滚。",
        shortDescription: "Run Skill improvement experiments against L3 RSI Server.",
        shortDescriptionZh: "连接独立 L3 RSI Server 运行四阶段 Skill 进化实验。",
        category: "rsi",
        icon: "icon.svg",
        quickStart: {
          prompt:
            "Set up a Skill improvement experiment in the RSI Experiment Workbench against my local RSI stack, and walk me through the four stages.",
          promptZh:
            "在 RSI 实验工作台里针对本机 RSI 栈搭一个 Skill 进化实验，并带我走完四个阶段。",
        },
      },
    ],
    "PluginLibraryModule.workbenches": [
      {
        id: "rsi-experiment-workbench.workbench.rsi-experiment",
        name: "rsi-experiment",
        path: "workbenches/rsi-experiment",
      },
    ],
  },
})
export class RsiExperimentWorkbenchPlugin {}

export default { modules: [RsiExperimentWorkbenchPlugin] } satisfies Plugin;
