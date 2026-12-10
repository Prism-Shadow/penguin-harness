# 首次启动不再索要权限；CPU 与内存采集改为手动开启，并支持 macOS 与 Windows

- **Date:** 2026-12-10
- **Type:** fix
- **Scope:** `desktop`, `web`, `plugins`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)
- **Issue:** [#2128](https://github.com/Prism-Shadow/penguin-harness/issues/2128)
- **Breaking:** yes — 管理员开启采集之前，任务管理器不显示 CPU 与内存

[English](2026-12-10-first-launch-no-elevation.md)

桌面应用启动时不再要求输入管理员密码。macOS 上自动安装 `penguin` 命令时，只尝试以普通权限创建 `/usr/local/bin/penguin` 软链。没有 Homebrew 的 Mac 上创建该目录需要 root，启动时记为「需要授权」，不弹授权框。页面随后显示一条可关闭的横幅：「penguin 命令尚未安装：写入 /usr/local/bin 需要管理员权限。」，附「安装 penguin 命令…」按钮。只有按下该按钮、应用菜单项或命令面板中的同名命令后，才会出现管理员授权框。用关闭叉关掉的横幅在该浏览器中不再出现。取消授权后，自动安装与横幅都不再出现，与此前取消授权的效果相同。Windows（用户 PATH）与 Linux AppImage（`~/.local/bin`）本就无需提权，行为不变。已有的 `penguin` 软链照常可用。

任务管理器只在新设置「采集 CPU 与内存」开启时采集 CPU 与内存。该设置缺省关闭，管理员在「设置 › 插件 › 任务管理器」中修改。关闭时服务端不读 `/proc`、不运行 `ps` 或 PowerShell，页面列出进程但不显示 CPU 与内存两列。管理员会在摘要下方看到「开启采集」；成员看到由谁开启的说明。`GET /api/me/tasks` 以 `systemUsage: { collecting, canChange }` 报告这一状态。

开启后，macOS 与 Windows 也能显示这些数字，与 Linux 一样无需提权。macOS 每次读数运行一次 `ps -A -o pid=,ppid=,rss=,time=`；Windows 在一次 PowerShell 运行中读取两次 `Win32_Process`。CPU 仍是两次读数之间占一个核的百分比，与 Linux 相同；进程的数字包含其存活的子进程。

## 兼容性

已有的数据根同样采用缺省值，因此此前在 Linux 上显示 CPU 与内存的任务管理器，更新后不再显示。管理员在任务管理器页按「开启采集」，或在「设置 › 插件 › 任务管理器」中开启，即可恢复。
