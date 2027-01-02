# CI 在 Windows 上恢复保存构建产物

- **Date:** 2027-01-01
- **Type:** process
- **Scope:** `ci`, `tooling`
- **PR:** [#2629](https://github.com/Prism-Shadow/penguin-harness/pull/2629)

[English](2027-01-01-windows-build-cache.md)

每日构建与发布流程中的 Windows 运行时任务恢复正常。自 [#2600](https://github.com/Prism-Shadow/penguin-harness/pull/2600) 起，该任务在第一个包处就会停止：GNU tar 把归档路径中的盘符当成了另一台计算机的名字。现在 `scripts/ci-build-cache.mjs` 通过标准输入输出把归档交给 tar。
