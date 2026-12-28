# 减少打开对话和再次启动桌面应用时的重复工作

- **Date:** 2026-12-27
- **Type:** fix
- **Scope:** `desktop`, `web`, `server`, `hmr`, `plugin`
- **PR:** [#2567](https://github.com/Prism-Shadow/penguin-harness/pull/2567)

[English](2026-12-27-desktop-web-startup.md)

桌面应用在加载完整界面前先检查是否已有实例运行。快速启动时不再创建额外的进度窗口。Web App 推迟了打开对话时的侧栏角标查询。

## 细节

- Windows 版新增可选参数 `--start-in-tray`。窗口隐藏时，服务端仍会执行定时任务。
- 本机直连且客户端接受未压缩内容时，服务端跳过了静态资源压缩。其他客户端同时请求相同内容和编码时共用一次压缩结果。每个 HTTP 请求只记录一次。
- 分批检查插件接口，查询插件申请列表时复用了已读取的包声明。
- 网页资源包解压改为异步执行，保存回滚副本时跳过了已解压的依赖目录。
- 新增 `PENGUIN_STARTUP_METRICS=1` 开关，在每个启动阶段结束时记录耗时、CPU 时间和服务端进程的内存占用。
