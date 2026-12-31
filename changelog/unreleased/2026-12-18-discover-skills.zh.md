# Workspace 中的 Skill

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `amsp`, `core`, `library/plugin`, `library/project`, `library/session`, `library/workspace`, `server`, `cli`, `web`
- **PR:** [#2302](https://github.com/Prism-Shadow/penguin-harness/pull/2302)

[English](2026-12-18-discover-skills.md)

Session 现在可以使用所在代码仓库里的 Skill：有人同意后即可用，无需先安装到 Agent 上。

## 细节

- 有人同意之前，仓库里的 Skill 不会进入系统提示词，也不会出现在**技能**菜单里。消息输入框上方会出现一条提示，列出它们的名称，每个仓库只问一次；在此期间消息照常发送，只是不带这些 Skill。回答保存在 Project 的 `[workspace_trust]` 表中，可在**技能**菜单底部更改。
- 有这样的 Skill 等待回答时，`penguin run` 和 `penguin chat` 会打印一行提示，`--trust-workspace` 表示同意。Agent 不能同意：`PUT /api/projects/:projectId/workspace-trust` 拒绝本地 API token。
- 从 Workspace 向上直到 Git 根目录，读取每一级的 `.agents/skills` 和 `.claude/skills`；同名时离 Workspace 最近的一个优先，已安装的排在最后。同意后，这些 Skill 会连同 `SKILL.md` 的路径列进系统提示词，也会出现在消息输入框的**技能**菜单和 `/` 选择器里。
- 仓库里的文字有限制：Skill 的文件夹名必须合法，frontmatter 不超过 4 KB，Skill 文件夹或 `SKILL.md` 是链接时会跳过，描述合并成一行且最多 1,024 个字符。除描述的规则外，其余同样适用于从文件夹导入。
- `SKILL.md` 中写 `disable-model-invocation: true`，这个 Skill 就不会列进系统提示词，用户仍然可以选中它，Task 运行期间也可以。
- `GET /api/projects/:projectId/agents/:agentId/skills` 新增可选参数 `?workspace=<绝对路径>`，带上时还会返回 `workspaceSkills: {names, trusted}`；不带时和以前一样，只返回已安装的 Skill。
