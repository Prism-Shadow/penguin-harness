# PR 与 main 推送只在 Linux 上测试，macOS 和 Windows 改为每晚运行

- **Date:** 2026-12-08
- **Type:** process
- **Scope:** `ci`
- **PR:** [#2082](https://github.com/Prism-Shadow/penguin-harness/pull/2082)

[English](2026-12-08-ci-linux-only-per-push.md)

PR 的 CI 和 `main` 推送不再启动任何 macOS 或 Windows 运行器上的任务：没有 `test-macos`、`test-windows` 分片，没有 `installer-windows`，`runtime` 只构建 Linux 一路。这一判断集中在 CI 规划的一处（`scripts/ci-plan.mjs` 中的 `crossOSRequested`）：只有 `schedule` 事件或传入 `platforms: all` 的运行才会测试 macOS 和 Windows。每晚的定时工作流、发布前的校验和 `ci:full` 标签都会传入它，因此这三处仍覆盖全部平台；`ci.yml` 的手动运行新增 `platforms` 输入（默认 `all`），可在分支上跑完整矩阵：`gh workflow run ci.yml --ref <分支> -f platforms=all`。

CI 规划仍会识别与操作系统相关的输入（OS 相关包自身的源码、文件名或内容涉及操作系统的文件、lockfile、安装器或 runtime 路径），但不再据此选择任务；在 PR 上，它会给出一条提示，并在 plan 摘要中写明在该分支上运行 macOS 和 Windows 的命令。Windows 安装器任务现在依据规划中单独的 `windows_installer` 选择，必需的 `ci` 门禁也按它判断。
