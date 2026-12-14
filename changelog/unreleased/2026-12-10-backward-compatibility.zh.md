# 向后兼容：2026-12-10

- **Date:** 2026-12-10
- **Type:** refactor
- **Scope:** `server`, `desktop`
- **PR:** [#2137](https://github.com/Prism-Shadow/penguin-harness/pull/2137)
- **Issue:** [#2126](https://github.com/Prism-Shadow/penguin-harness/issues/2126)

[English](2026-12-10-backward-compatibility.md)

移除桌面模式（[该改动](2026-12-10-desktop-plain-client.zh.md)）保留了三处垫片，使不同时期热推送的平台与已安装的层仍能一起启动。磁盘上的内容不变：`server.lock`、会话行与配置文件的格式都不变，用户无需任何操作。

## 垫片

| 旧形态 | 保留了什么 | 生效范围 | 移除时机 |
| --- | --- | --- | --- |
| 本改动之前推送的平台运行在新层上 | `config.desktopToken` 仍列在热更新握手里（恒为 `null`），`platform.desktop` 仍然登记（为 `null`），这样的平台照常通过握手、按普通服务端运行：没有桌面链路，其桌面路由的表现与没有应用连接时相同 | 本版本起的层 | 1.0 |
| 新平台运行在旧层上 | 缺少 `platform.desktopLink` 时平台退回读取 `platform.desktop`，中继查找端口（`shellPortOf`）时退回 `process.parentPort`，旧版桌面应用的服务端因此保有中继 | 本版本起的平台 | 1.0 |
| 以桌面 token 作为接受自身来源的开关 | 早于 `PENGUIN_ACCEPT_OWN_ORIGIN` 的层不发布 `acceptOwnOrigin`，平台照旧由 `desktopToken` 推出它 | 本版本起的平台 | 随 Penguin Remote 过渡期结束（0.3.0） |
