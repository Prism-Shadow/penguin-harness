# 修复 Windows 自动更新异步启动失败后窗口无法恢复与清场竞态

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `desktop`

[English](2026-12-25-windows-desktop-updater-recovery.md)

Windows 更新关闭窗口并停服后，若异步启动安装包失败，桌面端现在会捕获异常并恢复窗口与服务。清场期间点击托盘或通知也不再误开窗口。

## 细节

- `windows-updater.ts` 捕获 `super.quitAndInstall` 抛出的异常。异常会重置 `quitAndInstallCalled` 并派发错误事件。
- `updater.ts` 在 `installPrepared` 期间收到错误会调用 `installGate.restore()`。错误不再落入 `"check"` 分支。
- `main.ts` 在 `showMainWindow` 与 `navigateMainWindow` 中增加退出与清场防护。
- 新增 `update-install-gate` 与 `windows-updater` 恢复测试。
