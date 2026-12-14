# 插件页的可升级提示行回到所在句子的节奏上

- **Date:** 2026-12-10
- **Type:** fix
- **Scope:** `library/plugin`
- **PR:** [#2129](https://github.com/Prism-Shadow/penguin-harness/pull/2129)
- **Issue:** [#2116](https://github.com/Prism-Shadow/penguin-harness/issues/2116)

[English](2026-12-10-market-notice-rhythm.md)

插件页标题下的提示行（「4 个可升级 · 升级 · 忽略」）中，「升级」与「忽略」改用共享的 `TextAction` 文字按钮（「[升级]」「[忽略]」），字号与句子一致并按基线对齐；此前它们是小一号的链接按钮，在句子旁居中对齐。两个按钮成组排列，彼此间距小于与句子的间距，换行时沿用提示区的纵向间距。更新圆点悬挂在页面内边距中，使句子与页面标题左缘对齐；该行的上间距也与标题下其他提示一致。
