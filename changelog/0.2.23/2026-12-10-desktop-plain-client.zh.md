# 桌面应用成为普通客户端，更新前先停掉本安装的所有进程

- **Date:** 2026-12-10
- **Type:** fix
- **Scope:** `desktop`, `server`, `web`, `docs`
- **PR:** [#2137](https://github.com/Prism-Shadow/penguin-harness/pull/2137)
- **Issue:** [#2126](https://github.com/Prism-Shadow/penguin-harness/issues/2126)
- **Breaking:** yes — `/api/me` 不再带 `desktopMode`，`PENGUIN_DESKTOP_TOKEN` 不再生效，桌面应用不再是单用户

[English](2026-12-10-desktop-plain-client.md)

桌面模式与附着模式均已移除。无论服务端由桌面应用、`penguin server` / `penguin web`、launchd 还是 cron 启动，行为都一样；桌面应用是它的客户端，只多一份自己的凭据：写入数据根的 `desktop` 会话。从窗口或菜单更新应用时，现在会先关闭窗口、停掉本安装的所有进程，再交给 ShipIt（macOS）、NSIS（Windows）或 AppImage 替换文件——此前只要有用自带命令启动的 `penguin server` 或 `penguin web` 在运行，就会出现「App Still Running」或安装器的「无法关闭」。

## 启动与退出

- 数据根上有服务端时应用直接连上它，没有时才自己启动一个。两种情况下都用写入的会话为窗口登录，并打开桌面链路 `GET /api/desktop/link`：这条 WebSocket 承载更新器、托盘、文件夹授权、窗口与内置浏览器的消息，即此前由子进程消息端口承载的那些。
- 持锁的服务端属于本安装、但报告的版本与应用不同（更新前就在运行的旧进程）时，应用停掉它再启动自己的；其他安装的服务端不论版本都照常连接。不是应用启动的服务端离开后，应用先等最多 10 秒，看它会不会回来，再启动自己的。
- 退出时只停掉应用自己启动的服务端。

## 更新

- 所有安装路径都经过同一道关口：关闭所有窗口（有未保存修改的窗口先询问，选择**继续编辑**即取消更新，什么也不停），停掉应用自己的服务端，再停掉从本安装运行的其他进程——数据根上的服务端若运行本安装，经其关停端点停下，其余先 SIGTERM、再 SIGKILL（Windows 上为 `taskkill /T /F`）。进程按可执行文件路径是否位于 `.app` 包、安装目录或 AppImage 之内判定，从不按名称；应用自己的进程与 Squirrel 的 ShipIt 不受影响。
- `desktop.log` 逐个记录停掉的进程、其命令与停止方式。某个进程不肯退出或又被拉起（launchd 任务、cron 条目、系统服务）时，更新在约 30 秒内停止，并弹窗说明它的 pid、命令与父进程；随后窗口重新打开。
- 应用信息弹窗在应用窗口里只走桌面一条路径，与服务端由谁启动无关；应用尚未连上时，区块只显示一行说明与文字动作**重试**，中继返回 `503` `shell_unreachable`，不再退回 `penguin update`。

## 服务端

- 每台服务端都提供桌面路由。它们检查调用方是否为 `desktop` 会话、以及是否有应用连接：其他会话返回 `403` `desktop_shell_only`，没有应用连接时返回 `503` `shell_unreachable`。`POST /api/desktop/shutdown` 改为要求管理员的 `desktop` 会话，不再用 Bearer token。
- 桌面应用里可以管理用户与 Project 成员，`desktop_single_user` 拒绝已移除。无论服务端由谁启动，都会打印首次登录链接。
- 只要有桌面应用连接到服务端，内置浏览器就可用，与服务端由谁启动无关；没有连接时服务端提供系统 Chrome 后端，并可作为机器接受 hub。
- `PENGUIN_ACCEPT_OWN_ORIGIN=1`（应用为自己启动的服务端设置）取代桌面 token，成为 Penguin Remote 过渡期接受请求自身来源的开关。

## 兼容性

- 读取 `GET /api/me` 中 `desktopMode` 的 API 客户端将读不到它：改用 `sessionVia === "desktop"` 识别桌面应用的窗口。
- 设置 `PENGUIN_DESKTOP_TOKEN` 来调用桌面端点的脚本，须改为以 `desktop` 会话登录；`/api/auth/claim` 不再兑换桌面 token。
- 与此前推送的平台及旧层的兼容见[向后兼容](2026-12-10-backward-compatibility.zh.md)。
