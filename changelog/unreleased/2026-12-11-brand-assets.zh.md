# 新增收录 PenguinHarness 标志文件的品牌素材

- **Date:** 2026-12-11
- **Type:** process
- **Scope:** `assets`
- **PR:** [#2150](https://github.com/Prism-Shadow/penguin-harness/pull/2150)

[English](2026-12-11-brand-assets.md)

仓库根目录的 `assets/` 新增官方标志文件，参照 vLLM 的 media kit 组织。内容包括图标，以及与 penguin.ooo 页头一致的横排组合标志（图标在左、“PenguinHarness” 在右）。图标颜色固定不变。浅色背景版的图标与组合标志为透明背景；深色背景版的图标保留白色底板，名称为近白色。均提供 SVG 与透明背景 PNG（图标 256/512/1024 px，组合标志宽 600/1200/2400 px）。名称使用 Sora SemiBold（SIL OFL 1.1，取 Sora 可变字体字重 600 的静态实例）并转为轮廓路径，SVG 不依赖任何字体。浅色背景上的名称为企鹅海军蓝 `#0b2963`，取自图标弧线渐变的深色节点；深色背景上的名称为 `#f0f0f0`。`assets/README.md` 与 `README.zh.md` 给出预览表、使用方式、留白与最小尺寸、颜色、应当与不应当以及字体说明；根目录 README 链接到它。

## 细节

- `assets/scripts/build.mjs` 以 `packages/landing/public/penguin-logo.svg` 和上述 Sora SemiBold 实例为输入重新生成全部文件，该实例的来源提交、实例化命令与 sha256 记录在 `assets/README.md` 中。由 Playwright 的 Chromium 按页头的尺寸（图标 28 px、间距 8 px、名称 15 px、字重 600、字距 −0.02 em）排出名称并栅格化 PNG，字形轮廓直接从字体文件读取。
- `assets/scripts/png-alpha-bleed.mjs` 在每个完全透明的 PNG 像素下存入最近的边缘颜色，Alpha 不变。因此不按预乘 Alpha 缩放或导出的工具（如 LibreOffice 的 PDF 导出）不会画出深色毛边。
