# 编码 Agent 改界面前能找到界面规则

- **Date:** 2026-12-23
- **Type:** process
- **Scope:** `kit`, `web`, `agents`

[English](2026-12-23-agents-read-the-ui-rules.md)

仓库根目录新增 `AGENTS.md`，写明改什么之前先读什么；`CLAUDE.md` 为 Claude Code 引入它。组件库的指南现在和仓库的其他 Skill 放在一起，改界面的 Agent 能找到它；两份界面指南里过时的内容也已改正。

## 细节

- `/AGENTS.md` 和 `/CLAUDE.md` 现在是普通文件，不再被忽略。如果某个检出里它们原本是私有链接，拿到这次改动时，这两个链接会被直接替换，没有提示；链接指向的文件保持原样。仍想让 Agent 读取私有文件的，可以放在 `design/AGENTS.md`，`AGENTS.md` 会让 Agent 在它存在时读取。不要在原位置提交链接。
- `.agents/skills/penguin-kit` 是指向 `packages/kit/skills/penguin-kit` 的链接：只有一份来源，不需要同步。指南列出了整页区块，每个交互模式也单独成文件，Agent 只读需要的那一个。
- `penguin-harness-frontend` 现在讲 Web App 的行为。原来关于文档站、落地页、组件展示站和 `packages/ui` 的内容移到了它的 `reference/penguin-ui.md`。
- `AGENTS.md` 或这两份指南提到不存在的文件、脚本、命令或标题，或某一页里没有任何可核对的内容时，`node scripts/check-agent-guides.mjs` 会失败。组件库站点的测试会运行它。
- 组件库文档的 Markdown 页面会保留句子里提到的组件标签；以前 `<Toaster />` 只剩两个空的反引号。
