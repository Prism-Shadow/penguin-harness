# 沙盒拒绝执行命令时给出处理建议

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `library/sandbox`, `docs`
- **PR:** [#2363](https://github.com/Prism-Shadow/penguin-harness/pull/2363)

[English](2026-12-22-sandbox-setup-advice.md)

若当前会话的沙盒策略无法实施，命令仍会被拦截。错误信息会说明该等待检查结束、安装适用于本机的后端、修复自检失败的后端，还是选择一个能满足全部限制的后端。
