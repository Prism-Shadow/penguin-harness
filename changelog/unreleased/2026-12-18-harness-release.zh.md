# 组装 Linux x64 版 Harness

[English](2026-12-18-harness-release.md)

`scripts/pack-harness-release.mjs` 将指定的运行时和已准备好的 Harness 目录组装成 `manifest.tsv`。清单固定每个组件的版本和 SHA-512 摘要。相同输入复用相同归档；若已有产物与本次构建冲突，工具会拒绝覆盖。

随包交付的 HMR 选择记录（`lib/dist/hmr/harness.json`）单独作为资源打包。只切换选用的 Web 包不再改变 Host 摘要；修改常驻依赖仍会改变它。

每个 library plugin 在发布包中只保留一份，取自 Server 的 `dist/app-plugins/`。为此布局准备插件目录和随包交付的 HMR store 时，传入 `--skip-app-plugins`。其他构建的默认行为不变。
