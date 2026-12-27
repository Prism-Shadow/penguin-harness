import { Component } from "@prismshadow/penguin-core/plugin";
import type { Plugin } from "@prismshadow/penguin-core/plugin";

/**
 * Self-Evolution Mode: a mode of a conversation (`composerMode`), preinstalled on the Default Agent
 * (`preinstall`'s default) and on no other. A task sent with it on is done by background subagents, reviewed, turned
 * into a lesson and done again with that lesson; the Agent's version goes up only when blind judges
 * score the new one higher. `hooks/start.mjs` opens a run, `hooks/stop.mjs` keeps it going,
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
        title: "Self-Evolution Mode",
        titleZh: "自进化模式",
        descriptionZh:
          "交给智能体一件真实的工作：先打分，再改进，再重考。后台子智能体完成任务、复核、把失分原因写成经验，再带着经验从头重做；两名不知情的评委都判新版更高，智能体才升级版本，否则保持原样。",
        shortDescription:
          "Scores the task, learns from it, does it again, and upgrades only for a higher score. Takes several times as long and costs several times as much as a normal answer.",
        shortDescriptionZh: "先打分，再改进，再重考，考得更好才升级。耗时和花费是普通回答的数倍。",
        category: "rsi",
        icon: "icon.svg",
        composerMode: true,
        composerTitle: "Self-evolution mode",
        composerTitleZh: "自进化模式",
        composerDescription:
          "Runs an RSI Loop: scores the result, improves it in rounds, upgrades the agent only for a better score. Takes and costs several times a normal answer.",
        composerDescriptionZh:
          "跑一次 RSI Loop：先打分，再逐轮改进，考得更好才升级智能体。耗时和花费是普通回答的数倍。",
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
        version: "2026.12.26.16",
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
