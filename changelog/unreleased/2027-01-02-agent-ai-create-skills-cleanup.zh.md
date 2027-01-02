# 将共享 AI 创建与 Skill 组件迁出 library/agent 并通过命令机制调度 AI 对话

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `ui`, `agent`, `session`, `workbench`, `plugin`, `model`, `organization`, `setting`, `web`
- **PR:** [#2648](https://github.com/Prism-Shadow/penguin-harness/pull/2648)

[English](2027-01-02-agent-ai-create-skills-cleanup.md)

从 `library/agent` 移除 `src/web/ai-create/` 与 `src/web/skills/`，将纯 UI 组件归入 `@prismshadow/penguin-ui`，将 AI 草稿桥接迁回 `library/session` 并注册为 `"session.openAiChat"` 命令，同时将 Workbench 修复逻辑迁回 `library/workbench`。

## 细节

- 在 `@prismshadow/penguin-ui` 新增纯 UI 组件与工具（`SkillIcon`、`SkillTile`、`skillTileColor`、`SkillPickList`、`toggleSkillName`、`addSkillNames`、`removeSkillNames`、`composeAiPrompt`、`PromptFold`、`AiExamples`、`AiCreatePanel` 与受控 `AiCreateModal`）。
- 将 `ai-bridge.ts` 迁入 `library/session/src/web/chat/`，通过 `SessionAiChatLayer`（`WebAppModule.layers`）注册 `"session.openAiChat"` 命令，移除 `window` 自定义事件桥接（`onAiChatRequested`）及 `AppLayout` 耦合。
- 将 `workbench-repair.tsx` 迁回 `library/workbench/src/web/workbenches/`，改由 `executeCommand("session.openAiChat", ...)` 触发。
- 删除 `library/agent/src/web/ai-create/`、`library/agent/src/web/skills/`、对应 `package.json` 子路径导出以及 `packages/web/src/internal-hub.ts` 重导出，打断 `session/schedules -> agent` 与 `workbench -> agent` 的前端循环依赖。
