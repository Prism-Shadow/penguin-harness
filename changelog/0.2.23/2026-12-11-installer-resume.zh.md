# 安装器：中断后重跑即可，下载可续传

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `install.sh`, `install.ps1`, `library/machine`
- **PR:** [#2177](https://github.com/Prism-Shadow/penguin-harness/pull/2177)

[English](2026-12-11-installer-resume.md)

安装中途停下（Ctrl-C、ssh 断开、进程被杀、磁盘写满）后，可能留下工作目录和替换到一半的程序，而且每次重试都要把整个安装包重新下载一遍。在 `/tmp` 是小容量 tmpfs 的服务器上，旧版安装器还会每次都以 `tar: … Cannot write: No space left on device` 失败。现在重新运行同一条命令，就从上次停下的地方继续。

## 细节

- **同一时间只有一个安装。** 安装目录内加锁（有 `flock` 时锁 `.installer.lock`，没有时用记录 pid 的 `.installer.lock.d`；Windows 上为独占打开的 `.installer.lock`）：已有安装在运行时，第二个安装报错退出并给出运行中的进程，不动前一个的文件。
- **先清理残留。** 持锁的运行先收尾被杀的那次：替换到一半的安装回滚到旧版本（目录交换现在先把每个新目录记进 `.old.<pid>/.swap-journal` 再移入，新版本在最终路径运行通过后把备份标记为 `.committed`；已提交的备份只删除）。随后删掉残留的 `.install.*`、`.staging.*`，以及旧版安装器留在 `TMPDIR` 或 `/tmp` 下的工作目录（`tmp.*`，和机器安装携带的 `penguin-release.*`），前提是属于当前用户、只含安装器写入的文件、一小时内没有改动。
- **下载保留并续传。** 先取发布的 `.sha256`；安装包下载到 `<安装目录>/.cache/download`，归属于这个校验和，而不是提供它的下载源。部分下载会续传（`curl -C -`；Windows 上为 `Invoke-WebRequest -Resume`，Windows PowerShell 5.1 上为带 Range 的请求），换到另一个下载源也能续；已校验的直接复用（`Using cached download …`）；校验不符的保留文件会丢弃并重新下载一次。安装成功后删除下载，`--keep-download`（`-KeepDownload`）则保留。
- **提前检查剩余空间。** 下载前（发布清单给出安装包大小时）和解包前，检查安装目录所在文件系统，空间不够即以一行 `error:` 停下，写明文件系统、所需与可用的 MB 数。安装器不再向 `TMPDIR` 写任何文件。
- **失败时说明怎么办。** tar 步骤失败时指明是哪一步，不再以 tar 自己的输出收尾；它和磁盘空间报错都会说明重跑会复用什么。被中断的运行会说明保留了多少下载内容。提示不再要求手工删除文件。机器安装时，机器管理页显示的就是这些 `error:` 行。
- 从机器上移除程序（`library/machine`）时，一并删除锁、保留的下载和中断安装的工作目录。
- 旧版安装器留下的残留如何处理，见[兼容性说明](2026-12-11-backward-compatibility.zh.md#旧版安装器中断后留下的文件)。
