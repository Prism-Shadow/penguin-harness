import { Component } from "@prismshadow/penguin-core/plugin";
import type { Plugin } from "@prismshadow/penguin-core/plugin";

/**
 * RSI Loop: a switch of the composer (`composerMode`), shown as a button under the text box
 * (`composerButton`). Its name and descriptions stand here and, for the English description, in
 * `package.json`. The prompts under `hooks` say Self-Evolution Mode: they are text for the model.
 *
 * A task sent with it on is done by background subagents, improved and tested
 * again: a text in situations of its use, a program with tests, none of it seen by whoever improved it.
 * What helped becomes a lesson, and the Agent's version goes up only when that lesson helps on
 * another task, too. `hooks/start.mjs` opens a run, `hooks/stop.mjs` keeps it going,
 * `hooks/message.mjs` hears what the user says of a run with the mode on or off, and
 * `hooks/evolve.mjs` holds every decision. Data only: the class has no body and the package no
 * entry point; `build` writes this literal into `ifaces.json`.
 */
@Component({
  contributes: {
    "PluginLibraryModule.docs": [{ id: "evolve.docs", path: "docs" }],
    "PluginLibraryModule.cards": [
      {
        id: "evolve.card",
        title: "RSI Loop",
        titleZh: "RSI Loop 自进化",
        descriptionZh:
          "交给 Agent 一件真实的工作。后台子 Agent 先按现在的水平做出初版并打分，再改进、重考：文字放进使用它的新情境里试，程序用新的测试来跑。确认更好的结果归你。有效的做法写成经验，换一道同类题检验，确有帮助，Agent 才升级一个版本，否则保持原样。",
        shortDescription:
          "Scores the result, improves it and tests it again; the agent upgrades only if the new result does better. Much slower than a normal answer, at many times the cost.",
        shortDescriptionZh:
          "结果会打分、改进、重考，考得更好 Agent 才升级。比普通回答慢得多，花费高出许多倍。",
        category: "rsi",
        icon: "icon.svg",
        defaultInstall: true,
        composerMode: true,
        composerButton: true,
        composerCommand: "evolve",
        quickStart: {
          prompt:
            "Write a refund bot for a small regional train line: bot.py, offline, Python standard library only. Each line the traveler types gets one reply, and the bot remembers what was said before.\n\nThe refund fee depends on the time left before departure: free with 7 days or more; 10% of the fare with 48 hours or more but less than 7 days; 25% with 24 hours or more but less than 48 hours; 50% with less than 24 hours. Round each ticket's fee to the nearest 50 cents. When there is a fee, it is at least $5.\n\nTravelers write casually, change their minds, and ask about two tickets at once. Tell them the total fee and how much they get back. If something is missing, ask for it.\n\nKeep the code short enough that I can read it.",
          promptZh:
            "用 Python 写一个退票客服机器人 bot.py：不联网，只用标准库。旅客每输入一行，它就回一句，并记得前面说过的话。\n\n退票费看离开车还有多久：满 8 天免费；满 48 小时、不足 8 天，收票价的 5%；满 24 小时、不足 48 小时，收 10%；不足 24 小时，收 20%。每张票的退票费四舍五入到 0.5 元，要收费时最低收 2 元。\n\n旅客说话很随意，会改口，也会一次问两张票。告诉他退票费一共多少、能退回多少；缺什么就问什么。\n\n代码写短一些，我要能读完。",
        },
      },
    ],
    "PluginLibraryModule.hooks": [
      {
        id: "evolve.hooks",
        version: "2026.12.26.17",
        path: "hooks",
        user_prompt: [
          { command: "start.mjs", timeout: 30, trigger: "host" },
          { command: "message.mjs", timeout: 15 },
        ],
        stop: [{ command: "stop.mjs", timeout: 60 }],
      },
    ],
  },
})
export class EvolvePlugin {}
export default { modules: [EvolvePlugin] } satisfies Plugin;
