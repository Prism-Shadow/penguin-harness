import { Component } from "@prismshadow/penguin-core/plugin";
import type { Plugin } from "@prismshadow/penguin-core/plugin";

/**
 * Self-Evolution Mode: a switch of the composer (`composerMode`), shown as a button under the text
 * box (`composerButton`). A task sent with it on is done by background subagents, reviewed, turned
 * into a lesson and done again with that lesson; the Agent's version goes up only when blind judges
 * score the new one higher. `hooks/start.mjs` opens a run, `hooks/stop.mjs` keeps it going, and
 * `hooks/evolve.mjs` holds every decision. Data only: the class has no body and the package no
 * entry point; `build` writes this literal into `ifaces.json`.
 */
@Component({
  contributes: {
    "PluginLibraryModule.docs": [{ id: "evolve.docs", path: "docs" }],
    "PluginLibraryModule.cards": [
      {
        id: "evolve.card",
        title: "Self-Evolution Mode",
        titleZh: "自进化模式",
        descriptionZh:
          "交给智能体一件真实的工作：先打分，再改进，再重考。后台子智能体完成任务、复核、把失分原因写成经验，再带着经验从头重做；两名不知情的评委都判新版更高，智能体才升级版本，否则保持原样。",
        shortDescription:
          "Scores the task, learns from it, does it again, and upgrades only for a higher score. Takes several times as long and costs several times as much as a normal answer.",
        shortDescriptionZh: "先打分，再改进，再重考，考得更好才升级。耗时和花费是普通回答的数倍。",
        category: "rsi",
        icon: "icon.svg",
        defaultInstall: true,
        composerMode: true,
        composerButton: true,
        composerCommand: "evolve",
        quickStart: {
          prompt:
            "Our refund policy: free within 14 days of delivery. From day 15 to day 30, a 15% restocking fee, at least $5. After day 30, store credit only. The day of delivery is day 0. A customer returns three items today, March 3: a $24 mug delivered February 16, an $89 lamp delivered February 17, and a $40 rug delivered January 31. How much do we refund in cash, and what else do we give?",
          promptZh:
            "我们的退货规则：签收后 14 天内免费退。第 15 至 30 天收 15% 手续费，最低 5 元。超过 30 天只退储值卡。签收当天算第 0 天。顾客今天（3 月 3 日）退三件：2 月 16 日签收的 24 元杯子、2 月 17 日签收的 89 元台灯、1 月 31 日签收的 40 元地垫。现金一共退多少，另外还给什么？",
        },
      },
    ],
    "PluginLibraryModule.hooks": [
      {
        id: "evolve.hooks",
        version: "2026.12.22.1",
        path: "hooks",
        user_prompt: [{ command: "start.mjs", timeout: 30, trigger: "host" }],
        stop: [{ command: "stop.mjs", timeout: 60 }],
      },
    ],
  },
})
export class EvolvePlugin {}
export default { modules: [EvolvePlugin] } satisfies Plugin;
