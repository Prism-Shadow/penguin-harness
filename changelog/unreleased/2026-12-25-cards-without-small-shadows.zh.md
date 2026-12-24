# 卡片只有一条线，没有小阴影

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `packages/kit`, `packages/kit-site`, `plugins/software-development`

[English](2026-12-25-cards-without-small-shadows.md)

卡片看起来更安静：任何页面上，描边下都不再有小阴影。

## 细节

- 能打开内容的卡片（`interactive` 的 Card 和 Item、标题铺满整张卡的 EntityCard）去掉了描边下的小阴影，指针经过时也不再浮起：底色加一层浅色，按下时更深一些。
- 默认样式的 `interactive` Item 也有了与卡片相同的发丝线。
- 设计指南写明了这条规则和日期：卡片要么是安静的填充，要么是一条发丝线，只有浮动的东西才有阴影。应用中心的卡片是具名的例外。
- 网页设计指南的说法与此一致，并把「每个区块一个主操作」改为「每个视图一个主操作」。
