# 插件安装只写有变化的文件

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `core`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)
- **Issue:** [#2210](https://github.com/Prism-Shadow/penguin-harness/issues/2210)

[English](2026-12-14-incremental-plugin-installs.md)

在已装有某插件的 Agent 上再次安装该插件时，现在会先把磁盘上的内容与安装将写入的内容逐字节比较：

- **Skill 与 Hook 包**：文件夹已恰好是安装将写入的文件时保持原样。只要有任何差异（文件被改过、多出插件不带的文件、内部有空文件夹），仍与之前一样整体替换该文件夹。
- **工作台**：只写字节有差异的源文件，其余文件保持原位。没有任何差异且安装记录已是最新时，不写任何文件。每次安装仍会清除 `.harness/`，下一次加载按正在运行的 Harness 重新生成。

磁盘上的最终结果与之前相同；对大型工作台（其中 UI 打包文件超过 1 MB）只改动少数文件的更新，现在只写这几个文件。
