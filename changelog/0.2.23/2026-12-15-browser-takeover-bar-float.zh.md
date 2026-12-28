# 内置浏览器：Agent 提示条浮在页面之上，可以关闭

- **Date:** 2026-12-15
- **Type:** fix
- **Scope:** `plugins/browser-automation`, `ui`, `ui-gallery`
- **PR:** [#2263](https://github.com/Prism-Shadow/penguin-harness/pull/2263)

[English](2026-12-15-browser-takeover-bar-float.md)

Agent 的本轮操作持有标签页期间，内置浏览器会显示一条提示条：写明 Agent 正在做什么，带「接管」；接管后换成「交还给 Agent」。这条提示条原先占据工具行与页面之间的一行，会把页面往下推。现在它是浮在页面顶部居中的一行卡片，末端的「×」可以隐藏它。

## 细节

- 页面区紧接工具行，提示条出现、变化或撤去时页面都不移动。
- 卡片宽度固定：页面区宽度减去两侧少量间距，最多约 28rem。切换动作或接管、交还时按钮位置不变；文字过长时以省略号收尾，按钮与「×」保持完整。
- 提示条叠在遮罩之上、Agent 光标之下：页面锁定时它的按钮照常可点，光标的标签也不会被它遮住。
- 「×」只隐藏提示条，页面照旧锁定。以下情况提示条会回来：
  - 在锁定的页面上按下；
  - 接管或交还；
  - Agent 的下一轮操作。
- 提示条隐藏期间，地址栏后会出现一个状态图标代替它：机器人图标，接管后为手形。点一下图标，提示条就回来。
- 卡片多了「×」之后，为让各行在 1024 px 窗口的浏览器面板里仍能完整显示，英文界面中用户接管时的文案由 "Agent is waiting for you" 缩短为 "Agent is waiting"。Chrome 视图的卡片使用同一行文案。
- UI 包的 `Notice` 新增 `floating` 形态：叠在其他内容之上、底色不透明的卡片。组件库的「Agent 操作」展示板改为展示浮动提示条。
- 设计：[penguin-harness-design #726](https://github.com/Prism-Shadow/penguin-harness-design/pull/726)。
