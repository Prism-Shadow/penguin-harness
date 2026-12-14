# 桌面端：耐心等待慢速的首次启动，启动失败时说明原因并可重试

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `desktop`, `server`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)
- **Issue:** [#2194](https://github.com/Prism-Shadow/penguin-harness/issues/2194)

[English](2026-12-14-desktop-start-timeout.md)

桌面端此前只给自己拉起的服务端 30 秒宣告端口，超时即弹出只有堆栈的错误框并退出（「Timed out waiting for the embedded server's port announcement」）。现在只要服务端仍在工作就一直等；真正失败时在一个窗口里说明原因，并提供「重试」。

- **服务端报告启动进度。** 设置了端口文件（`PENGUIN_PORT_FILE`）启动的服务端，每进入一个启动步骤就打印一行 `[server] starting: <step>`，步骤持续期间每 5 秒重复一次，并附该步已用秒数。在终端里直接运行的服务端不多打印任何内容。格式经 `@prismshadow/penguin-server/start-progress` 导出。
- **不设固定时限。** 服务端进程存活且仍有输出，桌面端就一直等；只有进程退出，或连续 120 秒没有任何输出时才放弃。
- **启动窗口。** 拉起服务端超过 0.8 秒时，显示一个小窗口，写明当前步骤。10 秒后附上已用时间。30 秒后补一句「安装或更新后的首次启动可能需要几分钟」，并给出「打开日志」「退出」。主窗口出现后它即关闭；关闭它即退出应用。
- **失败也在这个窗口里说明。** 不再弹出错误框。窗口写明发生了什么（服务端退出、无响应，或宣告端口后不应答）。窗口还列出服务端自己打印的原因（如有）、最后的步骤、最后几行输出与 `desktop.log` 的路径，并提供「重试」「打开日志」「退出」。崩溃后重启失败时同样进入这个窗口。
- **不留残余进程。** 启动失败时先停掉服务端进程再报告，重试不会遇到被一个永不应答的服务端占着的 `server.lock`。
