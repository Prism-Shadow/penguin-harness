# 插件：较大的本地 tarball 现在能解包完成

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `library/plugin`
- **PR:** [#2142](https://github.com/Prism-Shadow/penguin-harness/pull/2142)
- **Issue:** [#2130](https://github.com/Prism-Shadow/penguin-harness/issues/2130)

[English](2026-12-11-fix-plugin-tarball-extraction-stall.md)

`penguin plugin install <file>.tgz` 可能以 0 退出、没有任何输出，也没有上传任何内容：解包时为某个写入流暂停了读取源，而该写入流在触发 drain 之前就被结束，读取源因此再也没有恢复，解包永远不会完成。

## 细节

- `extractTarballToDirectory` 现在不仅在写入流 drain 时恢复读取源，在写入流 finish 时也会恢复。
- 在 `library/plugin/test/tarball-extract.test.ts` 中补充了回归测试。
