# 插件 tarball 解包与资源下载在结束前先完成清理

- **Date:** 2026-12-10
- **Type:** fix
- **Scope:** `library/plugin`, `cli`
- **PR:** [#2123](https://github.com/Prism-Shadow/penguin-harness/pull/2123)

[English](2026-12-10-plugin-install-teardown-before-settle.md)

`extractTarballToDirectory` 现在要等它打开的每个文件都关闭后才结束，拒绝与成功两种情况皆然。此前，被拒绝的 tarball 会在已销毁的写入流仍在打开文件时就 reject，因此 `penguin plugin install <file.tgz>` 随即删除临时目录时，在 macOS 上可能报 `ENOTEMPTY`，而不是拒绝原因。

`fetchStream` 现在会等待停滞看门狗发起的响应体取消完成后再返回。此前，因长时间无数据而被切断的发布资源下载，会在被放弃的响应体尚未清理完毕时就把安装交给下一个镜像。
