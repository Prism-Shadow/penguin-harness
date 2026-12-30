# Harness Map 用一张世界地图展示 PenguinHarness

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `landing`, `ui`
- **PR:** [#2371](https://github.com/Prism-Shadow/penguin-harness/pull/2371)

[English](2026-12-22-harness-map-canvas.md)

[Harness Map](https://penguin.ooo/map/) 用一页展示 PenguinHarness 的技术全貌。页面最上面是一段可以复制的 Prompt：你的 Agent 拿到它，就会读完整张地图，讲清楚怎样维护这个项目。

## 详情

- **世界地图**：Agent 引擎是枢纽，19 个模块是它周围的城市，分成四组。地图四周是四棵树，每棵只有一个数字：仓库是代码行数，文件是文件数，CLI 命令是帮助文字的字符数，Skill 是字符数。
  - 指向一个模块，四棵树里属于它的条目和它占的份额随之点亮；指向一个条目，用到它的模块随之点亮。点一下就固定住，地址会记住这个选择。
  - 地图可以拖动，也可以用按钮、双指，或按住 Ctrl（Mac 上是 Cmd）滚动滚轮来放大。
  - 地图下方是所有模块共守的原则；选中模块时换成它自己的那一条。**了解更多**打开它的详情。
- **文档检查**逐个模块列出给人看的、给开发 Agent 的和给运行时 Agent 的文档，附上链接；缺哪一份也会写明。
- **场景**各用一句话讲清 Agent 怎样走完五条路线，测量过的写出质量、成本和速度。按一下按钮，就能复制让 Agent 去走一遍的 Prompt。
- 站点导航栏把这一页放在**更多**里。
- 站点导航栏的 GitHub 链接在取不到 Star 数时只显示图标，不再显示一条短横。
