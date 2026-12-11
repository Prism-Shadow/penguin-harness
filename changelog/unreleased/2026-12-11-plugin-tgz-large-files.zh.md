# 安装含大文件的插件 tarball 不再一声不响地退出

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `library/plugin`, `cli`, `server`
- **PR:** [#2149](https://github.com/Prism-Shadow/penguin-harness/pull/2149)
- **Issue:** [#2130](https://github.com/Prism-Shadow/penguin-harness/issues/2130)

[English](2026-12-11-plugin-tgz-large-files.md)

`penguin plugin install <file.tgz>` 现在能解包文件大于写入流缓冲区的 tarball（例如携带 base64 预览图的工作台），并与解包后的目录一样上传。此前，`extractTarballToDirectory` 在某个文件的写入流写满时暂停读取归档，只在该流触发 `drain` 时恢复；而在文件最后一块数据处写满的流会被立即结束，不再触发 `drain`，于是读取停止、事件循环再无待办：CLI 什么也不输出、什么也不发送，以退出码 0 结束。现在解包器在读取归档的每一块之前，等待所有正在写入的文件重新可写，写入流完成或关闭时同样视为可写。超出上限的 tarball 仍以 `tarballRefused` 拒绝，并以非零退出码结束。

服务端不经 npm 的插件安装（从 registry 与发布索引下载）用同一个函数读取 tarball，遇到这类包时可能同样卡住；本次修复同样覆盖这些安装。
