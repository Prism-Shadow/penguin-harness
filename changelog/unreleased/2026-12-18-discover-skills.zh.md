# 项目与 Workspace Skill 自动发现

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `core`, `library/plugin`, `web`
- **PR:** [#2302](https://github.com/Prism-Shadow/penguin-harness/pull/2302)

[English](2026-12-18-discover-skills.md)

新增持久化 Workspace 的项目 Skill 自动发现、SDK 显式用户目录发现、`disable-model-invocation` 手动触发支持，以及 Web 输入框的 Workspace Skill 列表查询。

## 细节

- 在 `core` 中新增持久化 Workspace（`.agents/skills` 与 `.claude/skills` 向上至 Git 根目录）、显式 `createAgent({ userHomeDir })` 用户目录与已安装 Skill 的就地发现；外部 Skill 在 `{{SKILL_METADATA}}` 中附带绝对 `SKILL.md` 路径，`disable-model-invocation: true` 跳过自动元数据注入，显式 `[use_skills]` 说明发送绝对 `SKILL.md` 路径并提示模型以该路径为基准解析相对资源。
- 为 `GET /api/projects/:projectId/agents/:agentId/skills` 增加可选的 `?workspace=<absPath>` 发现参数（不带参数时仍只返回已安装 Skill），并更新 Web 输入框的**技能**菜单与 `/` 选择器以列出当前 Workspace 与手动触发 Skill。
