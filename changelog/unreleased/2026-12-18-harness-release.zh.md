# 用已有的包组成 Linux x64 版 Harness

[English](2026-12-18-harness-release.md)

运行 `node scripts/pack-harness-release.mjs RELEASE.json INDEX.json OUT_DIR` 生成 `manifest.json`。在发布配置中，将 `main` 设为已选的 host、library 或 plugin 的完整包名。这个包的默认入口负责启动应用，不是常驻 HMR Host 的入口。生成清单时只记录选择，不加载代码。

发布配置指定每个包的确切版本，本地索引提供原包的 SHA-512。同一版本若有多个摘要，须用 `integrity` 明确选择。命令不读取安装目录，也不重新打包。相同的选择可以重复执行，不同的清单不能覆盖已有清单。
