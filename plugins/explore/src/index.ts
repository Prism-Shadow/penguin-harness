import { Component } from "@prismshadow/penguin-core/plugin";
import type { Plugin } from "@prismshadow/penguin-core/plugin";

/**
 * Exploration mode: a mode of a conversation (`composerMode`), preinstalled on the Default Agent
 * and on no other. After the conversation was compacted, or every so many messages
 * (`every_rounds`), two background agents start, apart from each other: `hooks/stop.mjs` has one
 * that looks back with the web, `hooks/stop-local.mjs` one that looks through the user's other
 * projects and their Claude Code and Codex conversations on this machine, where the machine is
 * theirs. Each works through one command, `hooks/look.mjs` and `hooks/dig.mjs`.
 * `hooks/note.mjs` hands what they found to the Agent with the user's next message. A hook the
 * background agent writes takes the approval mode of the conversation, as every other tool call
 * does.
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
          "后台智能体记下你的习惯，核对任务依赖的版本和规则有没有变化，并查看本机上的其他项目和你与 Claude Code、Codex 的对话，读到的内容会发给所用的模型。更正可能晚于第一个回答，也会多用 Token。它可以改动钩子，按审批模式处理。搜索网页需要绑定搜索模型。",
        shortDescription:
          "Looks on this machine and on the web for what your task needs, and notes your habits.",
        shortDescriptionZh: "在本机和网上查找任务需要的信息，并记下你的习惯。",
        category: "rsi",
        icon: "icon.svg",
        composerMode: true,
        composerTitle: "Exploration mode",
        composerTitleZh: "探索模式",
        composerDescription:
          "Looks on the web, and on this machine in your other projects and your Claude Code and Codex chats. What it reads goes to the model in use. Uses extra tokens.",
        composerDescriptionZh:
          "在后台上网核对，并查看本机上的其他项目和 Claude Code、Codex 的对话。读到的内容会发给所用的模型，也会多用一些 Token。",
        composerNotice:
          "It looks in your other projects and your Claude Code and Codex chats on this machine. What it reads goes to the model in use.",
        composerNoticeZh:
          "它会查看本机上的其他项目和 Claude Code、Codex 的对话，读到的内容会发给所用的模型。",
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
        version: "2027.01.01.1",
        path: "hooks",
        user_prompt: [{ command: "note.mjs", timeout: 15 }],
        stop: [
          { command: "stop.mjs", timeout: 60 },
          { command: "stop-local.mjs", timeout: 60 },
        ],
      },
    ],
  },
})
export class ExplorePlugin {}

export default { modules: [ExplorePlugin] } satisfies Plugin;
