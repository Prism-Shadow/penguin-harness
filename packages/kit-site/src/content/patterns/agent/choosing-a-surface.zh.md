## 概述

流程需要的空间一旦超出它的起点，就得在别处展开：原地展开、在跟随触发按钮的弹出层里、在页面旁边的侧边面板里、在盖住页面的对话框里，或者在一个单独的页面上。越往后，遮住的页面越多，对用户的打扰也越大。按下面的规则依次判断，选干扰最小、又能完整装下内容的那一种。

**适用于**

- 一个按钮、一行或一个链接要展示的内容，在原位置放不下。
- 你在两种界面之间犹豫，比如弹出层还是侧边面板，对话框还是页面。

**不适用于**

- 系统有话要告诉用户（结果、失败、警告）：用[通知层级](/patterns/notification-hierarchy)。
- 只是要把长文本缩短：用 [Clamped Text](/docs/components/clamped-text)，或者截断并配上提示。

## 用到的组件

- [Collapsible](/docs/components/collapsible) 和 [Accordion](/docs/components/accordion)：内联，原地展开更多细节。
- [Tooltip](/docs/components/tooltip)：给只有图标的控件加标签，里面的内容不可交互。
- [Popover](/docs/components/popover) 和 [Dropdown Menu](/docs/components/dropdown-menu)：跟随一个触发按钮的少量控件，或一组命令。
- [Sheet](/docs/components/sheet)，手机上用 [Drawer](/docs/components/drawer)：页面旁边的相关任务。
- [Dialog](/docs/components/dialog)：一个必须先完成、页面才能继续的简短任务。
- [Alert Dialog](/docs/components/alert-dialog)：一个需要用户做的决定，通常是不可撤销的操作。

## 状态

每种界面，按干扰从小到大排列。

| 界面 | 背后的页面 | 如何关闭 | 打开时焦点 | 关闭后焦点 |
|---|---|---|---|---|
| 内联 | 照常可用 | 同一个开关 | 留在开关上 | 留在开关上 |
| 弹出层 | 保持可见；点击外部会关闭弹出层 | Esc、点击外部、触发按钮 | 第一个控件 | 触发按钮 |
| 侧边面板 | 可见但被遮罩挡住 | Esc、关闭按钮、底部操作 | 底部以外的第一个控件 | 触发按钮 |
| 对话框 | 被遮罩挡住 | Esc、关闭按钮、底部操作 | 底部以外的第一个控件 | 触发按钮 |
| 警告对话框 | 被遮罩挡住 | 只能点底部操作，Esc 等同于取消 | 取消 | 触发按钮 |
| 页面 | 被替换 | 返回 | 页面标题 | 返回后回到原链接 |

## 行为规则

用第 1 至 6 条选择界面，以第一条匹配的为准。

1. 如果只是给只有图标的控件起个名字，或把被截断的值完整显示出来，用**提示（Tooltip）**。提示里没有可点击的东西。
2. 如果用户必须先做决定，其他事情才能继续，或者这个操作会销毁数据，用**警告对话框**。如果用户要填一些内容才能完成自己发起的任务，而且只需几个字段，用**对话框**。
3. 如果是屏幕上已有内容的更多细节，而且原地阅读更不容易丢失上下文，就**内联**展示：折叠面板、手风琴的一项，或可展开的截断文本。
4. 如果是跟随一个触发按钮的少量控件，每项一改就生效，关掉也不会丢任何东西，用**弹出层**。如果是一组命令，用**下拉菜单**。
5. 如果是有好几个字段和“保存”按钮的相关任务，或者要在保留页面的同时查看细节，用**侧边面板**。
6. 其他情况用**页面**：内容需要自己的 URL、自己的返回，滚动超过大约一屏，包含表格，或者要从中再打开别的界面。

所有界面都适用的规则：

7. 只有用户操作时才打开界面。不要在定时器或页面加载时弹出任何东西；系统要说的话按[通知层级](/patterns/notification-hierarchy)处理。
8. 如果关闭会丢失输入，就不能用弹出层。改用带明确“保存”的侧边面板或对话框，放弃更改前先询问。
9. 不要从模态界面里再打开模态界面。唯一的例外：在侧边面板或对话框里发起的不可撤销操作，可以用警告对话框确认。
10. 打开时焦点落在第一个控件上，绝不落在底部操作上，免得一按 Enter 就直接确认。关闭后焦点回到触发按钮。
11. Esc 只关闭最上层的界面。警告对话框把 Esc 当作“取消”。
12. 同一时间只打开一个弹出层或菜单；打开另一个时，先前那个会关闭。
13. 宽度小于 640px 时，含多个字段的弹出层改为抽屉（Drawer），侧边面板占满整个宽度。
14. 如果对话框的内容要滚动超过大约一屏，就改用侧边面板或页面。
15. 对话框是一个整体：底栏没有色带，也没有分隔线。按钮要么排在一行，要么全部竖排，主按钮在最上面。可滚动的内容在一条细线处截断，从不渐隐。

## 文案

| 场景 | en | zh |
|---|---|---|
| 不可撤销操作的警告对话框标题 | Delete `{name}`? | 删除 `{name}`？ |
| 说明会丢失什么 | Its 48 messages and 3 checkpoints will be deleted. This can’t be undone. | 它的 48 条消息和 3 个检查点都会被删除，无法恢复。 |
| 确认按钮重复同一个动词 | Delete | 删除 |
| 不做操作直接离开 | Cancel | 取消 |
| 保存侧边面板或对话框 | Save | 保存 |
| 放弃更改前询问 | Discard unsaved changes? | 放弃未保存的更改？ |
| 内联开关，收起和展开时 | Show the log / Hide the log | 显示日志 / 隐藏日志 |

## 参考

- Carbon Design System，[Dialogs](https://carbondesignsystem.com/patterns/dialog-pattern/)：模态与非模态对话框、什么时候不该用模态、不要嵌套模态、打开和关闭时的焦点。
- Carbon Design System，[Disclosures](https://carbondesignsystem.com/patterns/disclosures-pattern/)：弹出层只在用户请求时打开，同一时间只开一个，不放关键信息。
- GitHub Primer，[Progressive disclosure](https://primer.style/product/ui-patterns/progressive-disclosure/)：保持用户所在的位置，开关的图标要配文字。
- WAI-ARIA Authoring Practices，[Dialog (modal)](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)：打开时焦点移入，关闭时回到触发按钮。
