# 用已有的包组成 Linux x64 版 Harness

[English](2026-12-18-harness-release.md)

运行 `node scripts/pack-harness-release.mjs RELEASE.json INDEX.json OUT_DIR` 生成 `manifest.tsv`。`RELEASE.json` 指定每个包的确切版本，`INDEX.json` 提供原包的 SHA-512。同一版本若有多个摘要，须用 `integrity` 明确选择。

命令不读取安装目录，也不重新打包。单独更新 Setting 时，只有它的条目变化，Host 的摘要保持不变。相同的选择可以重复执行，不同的清单不能覆盖已有清单。
