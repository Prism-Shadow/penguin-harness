import { Component } from "@prismshadow/penguin-core/plugin";
import type { Plugin } from "@prismshadow/penguin-core/plugin";

/**
 * Exploration mode: a mode of a conversation (`composerMode`), preinstalled on the Default Agent
 * and on no other. `hooks/stop.mjs` starts a background agent after the conversation was
 * compacted, or every so many messages (`every_rounds`); `hooks/note.mjs` hands what it found to
 * the Agent with the user's next message; `hooks/look.mjs` is the one tool the background agent
 * works through. A hook the background agent writes takes the approval mode of the conversation,
 * as every other tool call does.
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
          "后台智能体不时回看对话：记下你的习惯，并核对任务依赖的版本、规则和日期最近有没有变化。更正可能晚于第一个回答，也会多用一些 Token。它可以改动钩子，按对话的审批模式处理。搜索网页需要项目绑定联网搜索模型。",
        shortDescription:
          "Notes your habits and checks what your task relies on. Web search needs a search model.",
        shortDescriptionZh: "记下你的习惯，核对任务依赖的信息。搜索网页需要项目绑定联网搜索模型。",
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
        version: "2026.12.29.1",
        path: "hooks",
        user_prompt: [{ command: "note.mjs", timeout: 15 }],
        stop: [{ command: "stop.mjs", timeout: 60 }],
      },
    ],
  },
})
export class ExplorePlugin {}

export default { modules: [ExplorePlugin] } satisfies Plugin;
