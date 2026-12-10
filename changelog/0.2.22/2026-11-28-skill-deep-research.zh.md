# 多模态工具插件新增深度调研 Skill

- **Date:** 2026-11-28
- **Type:** feature
- **Scope:** `plugins`, `skills`, `docs`
- **PR:** [#1949](https://github.com/Prism-Shadow/penguin-harness/pull/1949)

[English](2026-11-28-skill-deep-research.md)

`multimodal-tools` 插件新增 `deep-research` Skill。Agent 被要求调研一个问题、附来源对比方案或撰写报告时，会先规划子问题，用 `penguin tools search` 搜索，用 `penguin tools fetch` 阅读一手来源，把相互独立的子问题交给后台子 Agent，最后在工作区保存附编号来源的 Markdown 报告，并在对话中给出简短回答。简单查询仍由 `multimodal-tools` Skill 处理。

## 细节

- Skill 先确定工作量（简报、标准报告或深度调研），只在范围不清时提问；否则写明假设后继续。
- 每个子问题用多种查询搜索，并使用来源本身的语言；每个读取的网页都存入会话的 scratchpad，只读需要的部分；来源日志记在 `research/<slug>/` 下，同一个 URL 不读第二次。
- 每个子 Agent 拿到完整的任务说明，把发现写进工作区中的文件，只简短回复；主 Agent 用第二个来源核对关键数字，为每个结论搜索反面证据，并标出仍无法确认的内容。
- 报告写明日期、范围与假设，每个事实陈述都有行内引用，数字带单位和日期，推断与证据分开，来源按编号列出。调研过程中 Skill 从不使用 Agent 浏览器。
- 插件卡片的描述和 Skills 文档页的内置库表格都已列出这个 Skill。
