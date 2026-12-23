# 安装和启动时保留 Home 选定的版本

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `bootstrap`, `installer`, `server`, `machine`, `plugin`
- **PR:** [#2325](https://github.com/Prism-Shadow/penguin-harness/pull/2325)

[English](2026-12-18-activate-home-release.md)

普通启动只初始化空的 Home。换一个启动器，不会改变已有 Home 选定的版本。如果选定版本的文件缺失，启动器可以从同一份发行镜像补回文件，不改写版本选择和安装回执。

如果选定的版本启动失败，Server 会告警，本次使用随包提供的应用和 Web UI。下次启动仍会尝试原版本。你也可以登录后通过 HMR 更新。指向不安全位置的存储路径仍会被拒绝。

要切换版本，先停止目标 Home 的 Server，再运行对应平台的 `install.sh --manifest <path|url> --registry <url>`。安装器使用校验过的 runtime 自带的 Node，无需系统预装 Node。它先检查暂存文件，再提交 `hmr/harness.json`。安装中断后，只有确认尚未提交才会回滚；无法确定时保留备份和日志。

安装器直接读取 `npm pack` 生成的 library 包。Host 只列出所需的 library，不再内嵌第二份文件。普通插件安装仍检查整个包。
