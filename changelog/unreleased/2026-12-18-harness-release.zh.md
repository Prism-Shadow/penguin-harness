# 用已有的包组合 Harness 发行版

[English](2026-12-18-harness-release.md)

先在仓库根目录运行一次 `pnpm install --frozen-lockfile` 安装 `semver` 等依赖，无需构建。

每个目标平台运行一次 `node scripts/pack-harness-release.mjs RELEASE.json INDEX.json OUT_DIR`，分别写入不同的输出目录。目标平台由选定的 Node runtime 包决定，而不是打包机的操作系统。如果指定 `target`，它必须与 runtime 及带平台标识的 host 一致。

把 `main` 设为启动应用的 host、library 或 plugin 的完整包名，而不是常驻的 HMR host。打包脚本将选择写入 `manifest.json`，不运行应用。

发行版指定精确版本，本地索引提供各个包的 SHA-512。同一版本有多个摘要时，用 `integrity` 选定其中一个。脚本不扫描安装目录，也不重新打包。相同的选择可以重复生成，不同的清单不能覆盖原文件。
