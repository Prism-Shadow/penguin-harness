# 补全图标库致谢与第三方声明

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `kit`, `kit-site`, `skills`

[English](2026-12-29-third-party-credits.md)

“设置 → 通用与更新 → 版权信息”里的字体与图标许可在 Lucide 和 Octicons 之外，新增了 Kubai Icons 和 Simple Icons，并各附许可全文。

## 细节

- `THIRD-PARTY-NOTICES.md` 新增以下条目：字体霞鹜文楷 GB 屏幕阅读版（LXGW WenKai GB Screen）、Geist、Geist Mono 和 Shantell Sans；图标库 Kubai Icons 和 Simple Icons；组件库最初移植自的 shadcn/ui 源码；表情选择器使用的 Emojibase 数据。
- Lucide 的致谢改为对应全部主题，此前只列了两个。
- `packages/kit/NOTICE` 写明了组件站取自 shadcn/ui 的七张图片的来源。
- `.agents/skills` 中此前缺少来源和许可的第三方 Skill，都补上了来源；其仓库有许可文件的，也一并附上。
