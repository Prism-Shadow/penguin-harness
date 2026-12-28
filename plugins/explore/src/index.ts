import { Component } from "@prismshadow/penguin-core/plugin";
import type { Plugin } from "@prismshadow/penguin-core/plugin";

/**
 * Exploration mode: a mode of a conversation (`composerMode`), preinstalled on the Default Agent
 * and on no other. `hooks/stop.mjs` starts a background agent after the conversation was
 * compacted, or every so many messages (`every_rounds`); `hooks/note.mjs` hands what it found to
 * the Agent with the user's next message; `hooks/look.mjs` is the one tool the background agent
 * works through. `consent` puts the hooks of an Agent that carries this package under its user's
 * consent, so that what the background agent proposes to change there runs only when they agree.
 * Data only: the class has no body and the package no entry point; `build` writes this literal
 * into `ifaces.json`.
 */
@Component({
  contributes: {
    "PluginLibraryModule.docs": [{ id: "explore.docs", path: "docs" }],
    "PluginLibraryModule.cards": [
      {
        id: "explore.card",
        title: "Exploration Mode",
        titleZh: "探索模式",
        descriptionZh:
          "后台智能体不时回看对话：记下你的习惯，核对手头任务依赖的版本和文档有没有变化，把有用的发现附在你的下一条消息后面交给智能体。它也可以提出改动钩子，但只有你点了同意才会生效。搜索网页需要项目绑定联网搜索模型；没有时只查版本、发布说明和文档。",
        shortDescription:
          "Looks back in the background, notes your habits and checks whether what your task relies on is out of date. Web search needs a search model in the Project. Uses extra tokens.",
        shortDescriptionZh:
          "在后台回看对话，记下你的习惯，并核对任务依赖的信息是否过时。搜索网页需要项目绑定联网搜索模型。会多用一些 Token。",
        category: "rsi",
        icon: "icon.svg",
        composerMode: true,
        composerTitle: "Exploration mode",
        composerTitleZh: "探索模式",
        composerDescription:
          "In the background, notes your habits and checks whether what your task relies on is out of date. Uses extra tokens.",
        composerDescriptionZh:
          "在后台记下你的习惯，并核对任务依赖的信息是否过时。会多用一些 Token。",
        composerCommand: "explore",
        quickStart: {
          prompt:
            "List the dependencies of the project in this Workspace that are a major version behind, and for each one what I have to change in the code to move to the current version.",
          promptZh:
            "列出当前工作区项目里落后一个主版本的依赖，并逐个说明：升级到当前版本，代码里要改什么。",
        },
      },
    ],
    "PluginLibraryModule.hooks": [
      {
        id: "explore.hooks",
        version: "2026.12.27.1",
        path: "hooks",
        user_prompt: [{ command: "note.mjs", timeout: 15 }],
        stop: [{ command: "stop.mjs", timeout: 60 }],
        consent: true,
        settings: {
          every_rounds: {
            default: 0,
            min: 0,
            max: 50,
            title:
              "Exploration mode also looks back after this many messages (0 = only after a compaction)",
            titleZh: "探索模式每隔多少条消息也回看一次（0 = 只在压缩对话之后）",
          },
        },
      },
    ],
  },
})
export class ExplorePlugin {}

export default { modules: [ExplorePlugin] } satisfies Plugin;
