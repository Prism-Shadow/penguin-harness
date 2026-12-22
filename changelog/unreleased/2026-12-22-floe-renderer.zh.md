# Floe 回复画成实体块

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `packages/ui`, `packages/web-plugin`, `library/session`, `plugins/floe`, `packages/ui-gallery`
- **PR:** [#2349](https://github.com/Prism-Shadow/penguin-harness/pull/2349)

[English](2026-12-22-floe-renderer.md)

## 改动内容

- 用 Floe 写的回复，会在正文之间把各个块画成实体卡片，四套主题、浅色与深色都一样清楚：数字、图、分页、步骤、时间线、提示、进度、控件与表单。同一条回复里的文字、表格、代码与图示照旧显示，旧的 `a2ui` 回复不变。
- 数字可以写出原值与差值，并注明来源与日期。每张图都能展开成数据表，也能通过指向、触摸或方向键读数。
- 表单以外的控件在任何回复里都能用，旧回复也不例外。表单与写入输入框的按钮在回复等待回答时可用，任何操作都不会替读者发送。没发出的作答在刷新后仍在。
- 自进化报告是一张卡：先用一句话说明结果，再是分数、智能体版本与学到的内容，然后是图、各项得分、检查与丢分原因。「已退回」与「有提升」同样醒目。「标准漏了：」与「撤回这次升级」两个按钮就在卡片里。
- 关闭 Floe 插件后，回复以文字显示各块的内容，不会露出标签。
- 面向插件作者：插槽 `ChatModule.replyBlocks` 让插件在回复里画自己的块；`@prismshadow/penguin-ui/floe` 导出渲染器，供 Web App 以外的页面使用。
- `@prismshadow/penguin-ui` 的柱状图、折线图与散点图可以用更大的坐标轴字号，不用鼠标也能读数；滑块可以自定数值的写法。
