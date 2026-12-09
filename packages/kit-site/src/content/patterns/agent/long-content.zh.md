## 概述

超出空间的文字，在信息最少的地方截断，全文随时可看。路径和 ID 从中间截断，因为结尾才能区分各行。名称在末尾截断，悬停或聚焦时显示全文。长段落限制行数，并提供「展开」。日志、代码和宽表格在自己的框内滚动。错误和按钮文字从不截断，而是换行。

**适用于**

- 路径、ID、名称、模型、分支、URL、消息、日志或表格，在某个宽度或某种语言下可能比给它的空间更长。

**不适用于**

- 列表的项目太多，而不是太长：见[搜索与筛选](/patterns/search-and-filter)。

## 用到的组件

- [截断 Truncate](/docs/components/truncate)：单行，在末尾（`position="end"`）或中间（`position="middle"`）截断，全文写在 title 里。
- [Clamped text](/docs/components/clamped-text)：超过一定行数就截断的长段落，带「展开」。
- [工具提示 Tooltip](/docs/components/tooltip)：被截断的名称的全文，悬停和键盘聚焦时显示。
- [Log view](/docs/components/log-view)、[代码块 Code block](/docs/components/code-block) 与 [Scroll area](/docs/components/scroll-area)：长行在自己的框内滚动。
- [表格 Table](/docs/components/table)：会截断的列，以及可以横向滚动的框。

## 状态

| 文字类型 | 在哪里截断 | 全文 |
|---|---|---|
| 路径、ID、URL、分支、密钥 | 中间；保留结尾（路径用 `tail="segment"`） | title 与工具提示；ID 和密钥提供复制 |
| 名称、标题、模型 | 末尾，单行 | 悬停和聚焦时的工具提示 |
| 长段落（消息、描述） | 3 到 6 行之后 | 「展开」，原地展开 |
| 日志、代码、终端输出 | 不截断；在框内横向滚动 | 框本身 |
| 宽表格 | 各列按上面的规则截断；表格在框内横向滚动 | 单元格的工具提示 |
| 错误、警告、按钮文字 | 从不截断；换行 | 始终显示 |

## 行为规则

1. 路径、ID、URL、分支和密钥用 `Truncate position="middle"` 从中间截断，保留结尾。路径要保留完整的最后一段（`tail="segment"`）。
2. 名称、标题和模型用 `Truncate` 在末尾截断；被截断时它会把全文放进 `title`。名称还需要能用键盘查看时，外面再包一层 `Tooltip`，并传入 `title=""`，只显示一个。没有被截断时不加工具提示。
3. 长段落用 `ClampedText` 限制为 3 到 6 行，并提供原地展开的「展开」。不要弹出对话框来显示剩余内容。
4. 错误、警告和按钮文字从不截断。无论宽度和语言，都让它换行；按钮可以变高，但不能比容器更宽。唯一的例外是 Toast：标题最多 3 行，描述最多 4 行，其余内容放到「详情」后面（DESIGN.md §Long content）。
5. 日志、代码、终端输出和宽表格在自己的框内横向滚动。任何东西都不能让页面本身横向滚动（DESIGN.md §Long content）。
6. 用户会粘贴到别处的 ID、密钥和路径，旁边提供复制，用户永远不必去选中被截断的字符串。
7. 每个装文字的 flex 子元素都加 `min-w-0`，让它能收缩并截断，而不是把整行撑宽。
8. 路径、ID 和密钥用等宽字体。中文可以在任意两个字之间换行，只有简短的中文状态和错误文字加 `break-keep`。
9. 每处都用最坏情况测试：最长的真实路径、64 个字符的名称、中文和英文、390 px 宽。

## 文案

| 场景 | en | zh |
|---|---|---|
| 展开 | Show more | 展开 |
| 收起 | Show less | 收起 |
| 复制 | Copy path | 复制路径 |
| 已复制 | Copied | 已复制 |

## 参考

- Carbon Design System，[Overflow content](https://carbondesignsystem.com/patterns/overflow-content/)：末尾、中间和开头的截断；用工具提示显示全文；关键信息不截断。
- GitHub Primer，[Truncate](https://primer.style/product/components/truncate/)：带最大宽度和 title 的单行截断，以及原地展开。
- Apple Human Interface Guidelines，[Typography](https://developer.apple.com/design/human-interface-guidelines/typography)：文件名用中间截断。
