# 组合固定版本的 Harness 发行清单

- **Date:** 2026-12-18
- **Type:** process
- **Scope:** `scripts`
- **PR:** [#2299](https://github.com/Prism-Shadow/penguin-harness/pull/2299)

[English](2026-12-18-harness-release.md)

新增 `node scripts/pack-harness-release.mjs RELEASE.json INDEX.json OUT_DIR`，从已有的包生成不可变的 `manifest.json`。首次使用前在仓库根目录运行 `pnpm install --frozen-lockfile`，无需构建。

目标平台由选定的 Node runtime 决定，与打包机无关。每个目标平台使用不同的输出目录。`main` 指定负责启动应用的包，而不是常驻的 HMR host。

发行脚本使用 `semver` 校验精确版本并保留构建元数据。本地索引提供 SHA-512 摘要。同一版本对应多个摘要时，用 `integrity` 指定其中一个。重复生成相同的清单是安全的，不同的选择不能覆盖已发布的清单。
