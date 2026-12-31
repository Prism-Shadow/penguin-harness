# 每晚测试报告指出新出现的失败

- **Date:** 2026-12-23
- **Type:** process
- **Scope:** `ci`, `web`
- **PR:** [#2436](https://github.com/Prism-Shadow/penguin-harness/pull/2436)

[English](2026-12-23-nightly-comparison.md)

- `nightly-failure` issue 现在列出全部失败的测试，不再只列每个任务的前四个：先列前一晚没有失败的，再列仍在失败的和不再失败的。issue 未关闭期间，如果当晚没有新的失败，就不再追加评论；运行摘要中始终有完整的对比。
- 每个任务与它上一次真正运行的那一晚对比，因此某晚没有分到 macOS 运行器，不会让旧的 macOS 失败被当成新的。
- `packages/web/e2e/run.sh` 重新把模拟模型和服务器的输出写入 `packages/web/e2e-logs/`（可用 `E2E_LOG_DIR` 覆盖），运行失败时打印两者的末尾；构建、模拟模型或服务器没有成功启动时立即停止。每晚测试和 PR 的浏览器任务失败时会一并上传这些日志。
