# 每张排行榜读取自己的实验

- **Date:** 2026-11-30
- **Type:** fix
- **Scope:** `landing`
- **PR:** [#1986](https://github.com/Prism-Shadow/penguin-harness/pull/1986)

[English](2026-11-30-leaderboard-experiment-cache.md)

两张排行榜可以给各自的基线实验起同一个名字。网站现在从每张榜单自己的实验目录读取分数、逐题结果和来源链接。如果该榜单缺少引用的实验，构建时会报错，即使另一张榜单里有同名实验。
