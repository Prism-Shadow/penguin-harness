# 回归测试：含大文件的插件 tarball 能完整解包并安装

- **Date:** 2026-12-11
- **Type:** process
- **Scope:** `library/plugin`, `cli`
- **PR:** [#2149](https://github.com/Prism-Shadow/penguin-harness/pull/2149)
- **Issue:** [#2130](https://github.com/Prism-Shadow/penguin-harness/issues/2130)

[English](2026-12-11-plugin-tgz-large-files.md)

仅新增测试，行为不变。tarball 中的文件大于写入流缓冲区时（例如携带 base64 预览图的工作台），`penguin plugin install <file.tgz>` 曾经什么也不输出、什么也不发送，以退出码 0 结束。`extractTarballToDirectory` 随 tar 8 重写后（[#2141](https://github.com/Prism-Shadow/penguin-harness/pull/2141)）已修复此问题：它在每一块数据写完之后才结束文件。现由两组测试固定这一修复：

- `library/plugin/test/tarball-extract-large.test.ts`：大文本文件排在小文件之前、体积为几 MB 的 tarball 能解出全部文件且内容一致；同一个包超过调用方传入的解包上限时被拒绝，并写明上限。
- `packages/cli/test/plugin-commands.test.ts`：这样的 tarball 与其目录一样安装；解包后超过服务端 50 MB 上限的被拒绝，给出原因、以非零退出码结束，且不发送任何内容。
