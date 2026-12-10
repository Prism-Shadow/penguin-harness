## 概述

列表的搜索和筛选就地进行：边输入边更新结果，每个生效的筛选条件都显示为一个可单独移除的徽标，并用计数说明匹配了几个、总共几个。每个结果都显示它匹配的文字。跨整个产品搜索是另一个工具：命令面板。没有结果时，空状态写明搜了什么，并提供清除。

**适用于**

- 列表、表格或树的条目一屏放不下，或者用户要按名称找某一项。

**不适用于**

- 用户想跳到产品里的任意位置：用 ⇧⌘P 打开的命令面板（[Command](/docs/components/command)）。
- 用户为某个字段选一个值：用 [Combobox](/docs/components/combobox)。

## 用到的组件

- [搜索框 Search input](/docs/components/search-input)：输入框，带清除按钮，按 Esc 清空。
- 带移除按钮的[徽标 Badge](/docs/components/badge)：一个生效的条件。
- [下拉菜单 Dropdown menu](/docs/components/dropdown-menu) 或[弹出层 Popover](/docs/components/popover)：选择筛选条件的地方。
- [空状态 Empty](/docs/components/empty)：无结果（见[空状态](/patterns/empty-states)）。
- [命令面板 Command](/docs/components/command)：跨产品搜索。

## 状态

| 状态 | 显示什么 |
|---|---|
| 没有搜索词和筛选 | 整个列表，不显示计数 |
| 输入中 | 停止输入 150 毫秒后筛选列表，计数随之更新 |
| 有筛选条件 | 每个条件一个徽标、「全部清除」、计数 |
| 无结果 | 写明搜索词和筛选条件的空状态，带「清除筛选」 |
| 等待服务端搜索 | 当前结果保留，搜索框里显示 Spinner |

## 行为规则

1. 边输入边就地筛选列表，在最后一次按键 150 毫秒后执行。不要让用户按回车，也不要打开单独的结果页。
2. 跨整个产品的搜索交给命令面板（⇧⌘P），而不是列表自己的搜索框。
3. 每个生效的筛选条件显示为一个带移除按钮的徽标，写成「字段：值」（「项目：penguin-harness」）。不要把生效的条件藏在一个带圆点的按钮后面。
4. 只要有搜索词或筛选条件，就显示「全部清除」和计数：「15 个会话中的 2 个」。计数通过 `role="status"` 播报。
5. 在每个结果中高亮匹配的文字，用中性底色和中等字重，不用状态色。
6. 匹配时不区分大小写和重音符号，匹配名称中的任意词，而不只是开头。
7. 没有结果时，显示空状态，用引号写出搜索词，并写明筛选条件，只给一个操作：有筛选条件时是「清除筛选」，否则是「清除搜索」。
8. 搜索框里有文字时按 Esc 清空；为空时 Esc 交给外层处理（Search input 已经这样做）。
9. 用户留在这个视图、或之后回来时，保留搜索词和筛选条件；把它们写进 URL，筛选后的视图可以分享。
10. 等待服务端搜索时，保留上一次的结果，并在搜索框里显示 Spinner；不要清空列表。

## 文案

| 场景 | en | zh |
|---|---|---|
| 占位符 | Search sessions… | 搜索会话… |
| 筛选徽标 | Project: penguin-harness | 项目：penguin-harness |
| 移除条件（无障碍名称） | Remove the filter Project: penguin-harness | 移除筛选条件「项目：penguin-harness」 |
| 全部清除 | Clear all | 全部清除 |
| 计数 | 2 of 15 sessions | 15 个会话中的 2 个 |
| 无结果 | No sessions match “`{query}`” with these filters · Clear filters | 在当前筛选条件下，没有会话匹配「`{query}`」 · 清除筛选 |

## 参考

- Carbon Design System，[Search](https://carbondesignsystem.com/patterns/search-pattern/) 与 [Filtering](https://carbondesignsystem.com/patterns/filtering/)：即时筛选、以标签形式显示已生效的条件、全部清除、结果计数。
- GitHub Primer，[Empty states](https://primer.style/product/ui-patterns/empty-states/)：搜索后无结果时给出退路。
- Nielsen Norman Group，[Applying filters: batch vs. interactive](https://www.nngroup.com/articles/applying-filters/)。
