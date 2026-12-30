# Workspace 中的 Skill

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `amsp`, `core`, `library/plugin`, `library/workspace`, `web`
- **PR:** [#2302](https://github.com/Prism-Shadow/penguin-harness/pull/2302)

[English](2026-12-18-discover-skills.md)

Session 现在可以直接使用所在代码仓库里的 Skill，无需先安装到 Agent 上。

## 细节

- 从 Workspace 向上直到 Git 根目录，读取每一级的 `.agents/skills` 和 `.claude/skills`；同名时离 Workspace 最近的一个优先，已安装的排在最后。这些 Skill 会连同 `SKILL.md` 的路径列进系统提示词，也会出现在消息输入框的**技能**菜单和 `/` 选择器里。
- 仓库里的文字有限制：Skill 的文件夹名必须合法，frontmatter 不超过 16 KB，Skill 文件夹或 `SKILL.md` 是链接时会跳过，描述合并成一行且最多 1,024 个字符。除描述的规则外，其余同样适用于从文件夹导入。
- `SKILL.md` 中写 `disable-model-invocation: true`，这个 Skill 就不会列进系统提示词，用户仍然可以选中它，Task 运行期间也可以。
- `GET /api/projects/:projectId/agents/:agentId/skills` 新增可选参数 `?workspace=<绝对路径>`；不带时和以前一样，只返回已安装的 Skill。
