# 首次启动不再解压只有其他机器才用得到的程序副本

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `server`
- **PR:** [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521), [#2498](https://github.com/Prism-Shadow/penguin-harness/pull/2498)

[English](2026-12-25-copy-for-machines-when-needed.md)

应用自带一份用来安装到其他机器上的程序副本。此前每个新版本都会在首次启动时为所有人解压它：占用约 110 MB 磁盘、3 秒处理器时间和超过 1 GB 内存。现在第一次往其他机器上安装时才会解压。已经装过其他机器的，新版本仍会在首次启动时解压，好把那台机器更新到同一版本。

下次启动时还会清掉以前各版本的副本；通过 npm 和安装脚本安装的，此前会一直留着它们。第一次安装到其他机器之前，机器页显示的应用版本不带构建后缀。
