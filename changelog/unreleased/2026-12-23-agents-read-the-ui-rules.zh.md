# 编码 Agent 改界面前能找到界面规则

- **Date:** 2026-12-23
- **Type:** process
- **Scope:** `kit`, `web`, `agents`

[English](2026-12-23-agents-read-the-ui-rules.md)

组件库的指南现在和仓库的其他 Skill 放在一起，改界面的 Agent 能找到它；两份界面指南里过时的内容也已改正。

## 细节

- `.agents/skills/penguin-kit` 是指向 `packages/kit/skills/penguin-kit` 的链接：只有一份来源，不需要同步。每个交互模式单独成文件，Agent 只读需要的那一个。
- `penguin-harness-frontend` 现在讲 Web App 的行为。原来关于文档站、落地页、组件展示站和 `packages/ui` 的内容移到了它的 `reference/penguin-ui.md`。
- 这两份指南提到不存在的文件、脚本、命令或标题，或某一页里没有任何可核对的内容时，`node scripts/check-agent-guides.mjs` 会失败。CI 会运行它。
