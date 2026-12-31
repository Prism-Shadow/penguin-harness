# 钩子可以在模型读取之前改短工具结果

- **Date:** 2026-12-30
- **Type:** feature
- **Scope:** `core`、`amsp`、`plugin`、`session`、`web`
- **PR:** [#2595](https://github.com/Prism-Shadow/penguin-harness/pull/2595), [#2302](https://github.com/Prism-Shadow/penguin-harness/pull/2302)

[English](2026-12-30-tool-result-hook.md)

钩子包新增第四个钩子点 `tool_result`。它的脚本拿到一次工具调用和结果，可以回答一段文本让模型改读，例如去掉通过行的测试输出。安装、导入、超时和沙盒都与 `pre_tool_use` 脚本相同；脚本失败时，结果保持原样。

Trace 保留原文，并在其后的 `hook` 事件里记下模型读到的文本。恢复会话时直接再发这份文本，不再运行钩子。Web App 的工具卡片写明是哪个钩子改的，并可以查看原文。
