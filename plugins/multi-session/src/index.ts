/**
 * Multi-session mode (the server half, `.`): a mode of a conversation (`composerMode`). While it is
 * on, the Agent hands work out instead of doing it. `hooks/start.mjs` tells it how with each message
 * of the user's; `penguin worker …` and the board's routes are the server module's; in the Sessions
 * it starts, `hooks/worker.mjs` and `hooks/stop.mjs` see to it that each says what came of its work.
 *
 * `preinstall: true` is in so many words because a server module needs that to be listed for every
 * Project (PRFC-0030). For Agents it is what leaving it out means: the Default Agent gets it, others
 * by a click.
 */
import { Component } from "@prismshadow/penguin-core/plugin";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { MultiSessionModule } from "./server/module.js";

@Component({
  contributes: {
    "PluginLibraryModule.docs": [{ id: "multi-session.docs", path: "docs" }],
    "PluginLibraryModule.cards": [
      {
        id: "multi-session.card",
        title: "Multi-session mode",
        titleZh: "多会话模式",
        descriptionZh:
          "一个对话里同时推进几件事：智能体先问清每件事属于哪个工作区，再各开一个会话去做，给你链接和一块实时看板，自己随时可以接着和你说话。",
        shortDescription: "Hands each task to its own session.",
        shortDescriptionZh: "问清工作区，交给新会话去做。",
        category: "office-productivity",
        icon: "icon.svg",
        preinstall: true,
        quickStart: {
          prompt:
            "Three things at once: 1) write a one-page packing list for a weekend in the mountains; 2) write a small web page that counts down to New Year; 3) list the ten largest files in a folder I will name, and say which look safe to delete. Delete nothing.",
          promptZh:
            "同时做三件事：1）写一页周末进山的行李清单；2）做一个新年倒计时的小网页；3）列出我指定的文件夹里最大的十个文件，说说哪些看起来可以删，先别删。",
        },
        composerMode: true,
        composerCommand: "multi-session",
        // Self-evolution mode has the Agent do the work again and again in this conversation, this
        // one has it do none of it here.
        composerExcludes: ["evolve"],
      },
    ],
    "PluginLibraryModule.hooks": [
      {
        id: "multi-session.hooks",
        version: "2026.12.27.3",
        path: "hooks",
        user_prompt: [
          { command: "start.mjs", timeout: 15, trigger: "host" },
          { command: "worker.mjs", timeout: 15 },
        ],
        stop: [{ command: "stop.mjs", timeout: 15 }],
      },
    ],
  },
})
export class MultiSessionPlugin {}

export default { modules: [MultiSessionPlugin, MultiSessionModule] } satisfies Plugin;
