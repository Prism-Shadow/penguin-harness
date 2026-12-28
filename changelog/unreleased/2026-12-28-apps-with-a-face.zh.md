# Agent 做的应用有了自己的设计

- **Date:** 2026-12-28
- **Type:** feature
- **Scope:** `plugins/agent-development`, `library/ui-rules`, `packages/kit-site`

[English](2026-12-28-apps-with-a-face.md)

Agent 做应用时，现在会先设计再写代码：写下谁会打开它、页面替人算好哪些事、它像什么，并用字符画出第一屏。控件仍然来自 penguin-kit，页面的次序、颜色、大字和图画由 Agent 自己决定。

## 细节

- penguin-plugin Skill 新增 `reference/design.md`：要写的设计说明、页面的特色可以放在哪里、不滚动就该看到什么，以及对着截图回答的五个问题。Skill 的步骤和页面规则也据此重写。
- 应用能用之后，Agent 会以提出需求的人的眼光再看一遍：放进一个月的记录，对着截图说出最弱的三处，改好再交付。
- `look.mjs` 会在 1280 × 800 和手机宽度下测量第一屏，指出这些问题：彩色区域压在内容上方、第一行重复了上方区域的内容、内容开始得太低、图表被下边缘截断、一栏早早结束而旁边一栏还在继续、每一行都是同样的图、标记或文字、行太高以致一屏放不下几条、发送按钮离输入框太远，以及文字紧贴着色块的边缘。
- 新增组合 `lead`：一个大字答案，旁边是随数据变化的图画。`list-and-detail`、`filter-list`、`figures-chart`、`steps` 和 `ask-agent` 重新绘制，筛选项带数量，名称更大，操作直接放在行内。
- 起始页 `list` 和 `detail` 打开时先显示待处理的内容，`dashboard` 用大字给出答案。
- 加载后的提示不再把页面自己的区域或色块当作手写控件。手写的控件仍会指出。
