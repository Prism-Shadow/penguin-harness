# Move shared AI-create and skill widgets out of library/agent and route AI chat via commands

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `ui`, `agent`, `session`, `workbench`, `plugin`, `model`, `organization`, `setting`, `web`
- **PR:** [#2648](https://github.com/Prism-Shadow/penguin-harness/pull/2648)

[中文版](2027-01-02-agent-ai-create-skills-cleanup.zh.md)

Removed `src/web/ai-create/` and `src/web/skills/` from `library/agent`, relocated pure UI widgets into `@prismshadow/penguin-ui`, moved the AI draft bridge to `library/session` behind the `"session.openAiChat"` command, and moved workbench repair back into `library/workbench`.

## Details

- Added pure UI components (`SkillIcon`, `SkillTile`, `skillTileColor`, `SkillPickList`, `toggleSkillName`, `addSkillNames`, `removeSkillNames`, `composeAiPrompt`, `PromptFold`, `AiExamples`, `AiCreatePanel`, and controlled `AiCreateModal`) to `@prismshadow/penguin-ui`.
- Moved `ai-bridge.ts` into `library/session/src/web/chat/` and registered the `"session.openAiChat"` command through `SessionAiChatLayer` (`WebAppModule.layers`), removing the `window` event bridge (`onAiChatRequested`) and `AppLayout` coupling.
- Moved `workbench-repair.tsx` into `library/workbench/src/web/workbenches/` invoking `executeCommand("session.openAiChat", ...)`.
- Deleted `library/agent/src/web/ai-create/`, `library/agent/src/web/skills/`, their `package.json` subpath exports, and their re-exports from `packages/web/src/internal-hub.ts`, breaking the `session/schedules -> agent` and `workbench -> agent` web dependency cycles.
