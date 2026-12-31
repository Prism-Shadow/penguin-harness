# 安装器：不再把临时文件放进内存，耗时步骤逐一提示

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `install.sh`, `install.ps1`, `library/machine`
- **PR:** [#2162](https://github.com/Prism-Shadow/penguin-harness/pull/2162)

[English](2026-12-11-installer-low-memory.md)

`install.sh` 原先用 `mktemp -d` 在 `/tmp` 下建工作目录。在 `/tmp` 为 tmpfs 的 Linux 服务器上（Debian 13、Fedora、Arch 的默认配置），下载的安装包、从中取出的负载与解压后的程序树（`linux-x64` 合计约 1.6 GB）全部占用内存：2 GB 内存的机器上，安装要么在解压时报「No space left on device」失败，要么耗尽内存导致整机失去响应。此外，`Bundle checksum OK.` 之后的各个步骤都没有任何输出。

## 细节

- 工作目录改为安装目录（默认 `~/.penguin`）下的 `.install.XXXXXX`：位于磁盘，且与最终目录同一文件系统，程序移入暂存区由复制变为重命名。首次安装失败时，若安装目录是本次新建且为空，会一并删除。
- 下载的安装包在解开后即删除，取出的负载在解压后即删除；通过 `--archive` 传入的本地归档从不删除。
- 判断归档是安装包还是程序归档时只读取前 1 MiB，不再为此把整个归档多解压一遍。
- 新增进度行：`Opening installer bundle ...`、`Extracting ...`、`Installing ...`，升级时还有 `Removing the previous version ...`。`install.ps1` 原本已输出前两行，现补上后两行。
- 两层校验和、候选版本的预运行、目录交换与回滚均保持不变。
- 远程机器上的安装失败时，失败详情不再带上紧挨在程序报错之前的进度行（`Extracting ...`、`Installing ...`）。
