# 服务器数据根目录单实例系统文件锁

- **Date:** 2026-12-17
- **Type:** fix
- **Scope:** `server`, `desktop`
- **PR:** [#2238](https://github.com/Prism-Shadow/penguin-harness/pull/2238)

[English](2026-12-17-server-root-owner-lock.md)

在绑定监听端口或打开 `web.db` 之前，通过 `<root>/server.owner` 上的进程级操作系统文件锁强制限定每个本地数据根目录仅运行一个服务器实例，不受监听地址差异影响。

## 细节

- 同一数据根目录上的竞争启动即使在 `<root>/server.lock` 缺失时也会以退出码 `3` 拒绝；进程退出时由操作系统自动释放锁，启动失败时清理监听端口与所有权状态。
- 保留 `<root>/server.lock` 作为端口绑定后的 CLI 与桌面端发现记录，并保留用于识别旧版运行中服务器的回环探测（见[向后兼容](2026-12-17-backward-compatibility.zh.md)）。
- 将 `fs-native-extensions` 声明为服务器与桌面端的常规生产依赖以随包打包。
