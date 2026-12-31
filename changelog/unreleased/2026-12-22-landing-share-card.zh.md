# 浏览器标签和分享卡片换上新标语

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `landing`
- **PR:** [#2407](https://github.com/Prism-Shadow/penguin-harness/pull/2407)

[English](2026-12-22-landing-share-card.md)

首页的浏览器标签和分享标题改为「PenguinHarness - A more efficient, safer self-hosted platform for AI agents」，中英文相同。分享图片上的「From Vibe-Coding to Vibe-Finetuning」也换成了这句话。

## 细节

- 图片的文件名 `og-cover.png` 和尺寸不变，页面引用的地址改为 `og-cover.png?v=2`：Facebook 按地址缓存分享图片，沿用旧地址会一直显示旧图。
- 博客、插件和评估集页面共用这张图片，也改用新地址。
