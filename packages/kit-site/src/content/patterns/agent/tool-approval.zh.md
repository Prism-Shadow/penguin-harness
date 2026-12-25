## 概述

Agent 要运行命令、改文件或抓取网页时，先问一句，除非已有规则替用户做了决定。提问时展示原原本本的操作，给出从最窄开始的范围（仅本次、本会话内、本项目、始终），并说明更大的范围会保存哪条规则、这条规则会匹配什么。拒绝规则优先于允许规则。保存过的每条规则，之后都能找到并删除。用键盘决定和用鼠标一样快：Y、N、数字键选范围，J 跳到下一个等待中的调用。

**适用于**

- Agent 的工具调用要先得到用户同意才能运行：一条 shell 命令、写项目以外的文件、从新域名抓取内容。
- 你在做设置页，让用户查看并删除自己允许过的规则。

**不适用于**

- Agent 是在问用户选哪条路，而不是请求执行某个操作：用[问卷](/docs/components/questionnaire)。
- 应用要告知一件已经发生的事：见[通知层级](/patterns/notification-hierarchy)。

## 用到的组件

- [Tool](/docs/components/tool)：调用所在的那一行，包括输入和结果。
- [Confirmation](/docs/components/confirmation)：提问；`ConfirmationRequest` 里放原原本本的操作，`ConfirmationScope` 里放范围，带 `decision` 的“拒绝”和“允许”，以及决定后的结果。
- [Confirmation](/docs/components/confirmation#queue) 的 `ConfirmationQueue` 和 `ConfirmationQueueNext`：用 J 和 K 在等待中的调用之间跳转，并显示还有几个在等。
- [Permission Rule](/docs/components/permission-rule)：某个范围会保存的规则、它匹配的命令，以及已保存规则的列表。
- [Code Block](/docs/components/code-block)：原样展示命令。
- [Toast](/docs/components/toast)：删除规则后提供“撤销”。

## 状态

工具调用每个状态下用户看到什么，对应驱动它的 [AG-UI 事件](https://docs.ag-ui.com/concepts/events)。

| 状态 | AG-UI 事件 | 界面上显示 | 何时结束 |
|---|---|---|---|
| 参数传输中 | `TOOL_CALL_START`、`TOOL_CALL_ARGS` | 工具行显示待处理。还不提问：参数尚未确定 | `TOOL_CALL_END` |
| 由规则决定 | `TOOL_CALL_END` | 不提问。工具行直接运行或显示已拦截，并写明是哪条规则 | `TOOL_CALL_RESULT` |
| 等待审批 | `TOOL_CALL_END`，随后是带中断结果的 `RUN_FINISHED` | 提问：原原本本的操作、范围、“拒绝”和“允许”。队列计数加一 | 用户做出决定；新的一次运行带着决定继续 |
| 已允许 | `RUN_STARTED`（继续运行）、`TOOL_CALL_RESULT` | 结果行写明范围；工具行填入结果 | 结果返回 |
| 已拒绝 | `RUN_STARTED`（继续运行） | 结果行写明已拒绝；Agent 收到通知，不执行这一步继续工作 | Agent 的下一步 |
| 等待时运行停止 | `RUN_ERROR`，或运行被取消 | 提问换成一行说明：未作决定 | 永远不会变成“已允许” |

## 行为规则

一次调用如何决定：

1. 按“拒绝、询问、允许”的顺序检查已保存的规则，第一条匹配的为准；更具体的允许规则也不能推翻已匹配的拒绝规则。只有什么都没匹配、模式也不替用户决定时，才问用户。
2. 匹配到询问规则时，每次都问，而且只提供「仅本次允许」：询问规则存在的意义，就是这类调用永远不会被长期批准。
3. 展示原原本本的操作：完整的命令、路径或 URL，原样放进代码块。不能只给 Agent 自己写的概括；概括要出现时，用小字放在操作下面，并注明出自 Agent。换行和空白照原样保留，看不见的字符用 `U+202E` 这样的标记显示，代码块需要滚动时，在它下面写明还有多少行。修改文件时，把删去和加上的内容作为一处改动展示，同一件事不说两遍。需要让人知道的事写在问题正下方、调用内容之上：路径指向工作区之外，或有字符以标记代替。调用太长、把它推出可见范围时，按钮那一行写明上方有提醒，点一下就能回到那里。提问出现后，参数或路径所指的位置若有变化，撤回这次提问，重新再问。
4. 范围默认停在「仅本次允许」。由用户自己放宽，绝不预先选中更大的范围。
5. 只提供运行时真正能保持的范围：这一次调用、本会话（只存在内存里，会话结束就失效）、本项目（存入项目规则）、所有项目（存入用户自己的规则）。
6. 只要范围比本会话更大，就写明会保存哪条规则（等宽字体），并列出它会匹配和不会匹配的命令。保存能覆盖这次请求的最窄规则：程序加子命令，再加空格和 `*`，这样 `Bash(pnpm test *)` 匹配 `pnpm test src/auth`，不匹配 `pnpm testing`。
7. 复合命令（`&&`、`;`、`|`）要拆开逐段检查。“始终允许”为每一段各保存一条规则，预览里逐条列出。
8. 多个调用同时等待时，每个都单独提问，各自展示自己的命令。只有同一个工具的调用、范围为「仅本次允许」、每条命令都列出来时，才可以一次批准多个，而且“全部拒绝”要和“全部批准”放在一起。

键盘与焦点：

9. 用键盘把焦点移进提问后：Y 允许，N 拒绝，1 到 4 选择范围。J 跳到下一个等待中的提问，K 跳到上一个。每个字母都显示在对应的按钮上，而且只在可用时显示。在任何地方都能回答的按键要带修饰键，显示在按钮的提示里；它们只回答一个提问，这个提问在可见范围内，并且已经出现 0.7 秒；在此之前，它们是变淡的。
10. 提问出现时，绝不抢走输入框或其他字段的焦点。队列计数会告诉用户有提问在等；按 J 或点计数按钮就能过去。
11. Esc 永远不做决定。提问不能被关掉：它一直等到用户决定，或运行停止。

做出决定之后：

12. 用一行文字替换按钮，写明决定了什么、范围多大：「已在本会话内允许」「已在本项目中允许，并保存了 `Bash(pnpm test *)`」。
13. 提问绝不会因超时而变成“已允许”。如果运行先停止了，就说明这次调用未作决定。
14. 所有已保存的规则集中列在一处，写明效果、规则内容和保存位置。删除规则从下一次调用起生效，并在 Toast 里提供“撤销”。
15. 模式（放行编辑、计划模式）只改变哪些调用需要询问，不改变拒绝规则拦截什么。

## 文案

| 场景 | en | zh |
|---|---|---|
| 提问 | Run this command? | 允许运行这条命令？ |
| 关于文件的提问 | Edit `{file}`? | 允许修改 `{file}`？ |
| 在工作区之外 | This path is outside the workspace | 这个路径在工作区之外 |
| 允许按钮（显示范围时） | Allow | 允许 |
| 允许按钮（不提供范围时） | Allow once | 仅本次允许 |
| 最窄范围 | Only this time | 仅本次允许 |
| 会话范围 | For this session | 本会话内允许 |
| 项目范围 | Always, in this project | 在本项目中始终允许 |
| 所有项目 | Always, in every project | 在所有项目中始终允许 |
| 说明范围会保存什么 | Saves `{rule}`, which matches: | 将 `{rule}` 保存为规则，匹配： |
| 决定 | Deny / Allow | 拒绝 / 允许 |
| 已允许，仅本次 | Allowed only this time | 已允许（仅本次） |
| 已允许 | Allowed for this session | 已在本会话内允许 |
| 由规则允许 | Allowed by `{rule}` | 已按 `{rule}` 允许 |
| 由规则拦截 | Blocked by `{rule}`. You weren’t asked. | 已被 `{rule}` 拦截，没有询问你。 |
| 已拒绝 | Denied. The agent was told not to run it. | 已拒绝，Agent 已被告知不要运行。 |
| 未作决定 | Not decided. The run stopped. | 未作决定，运行已停止。 |
| 队列 | `{count}` waiting for approval | `{count}` 项等待审批 |
| 规则已删除 | Removed `{rule}` · Undo | 已移除 `{rule}` · 撤销 |

## 参考

- Claude Code，[Permissions](https://code.claude.com/docs/en/permissions)：先拒绝、再询问、后允许，第一条匹配的为准；`Bash(pnpm test *)` 这样的规则写法；规则保存在哪里。
- Claude Code，[Permission modes](https://code.claude.com/docs/en/permission-modes)：改变哪些调用需要询问的模式。
- Visual Studio Code，[Use tools with agents](https://code.visualstudio.com/docs/agents/run/tools)：批准一次、本会话、本工作区或始终，以及重置批准。
- Cursor，[Agent modes](https://docs.cursor.com/agent/modes)：运行模式和允许列表。该地址现在会跳转到 Cursor 的新文档。
- AG-UI，[Events](https://docs.ag-ui.com/concepts/events)：工具调用事件，以及 `RUN_FINISHED` 的中断结果。
- Shape of AI，[AI UX patterns](https://www.shapeof.ai/)：Agent 界面模式的合集。只链接和引用：其内容采用 CC BY-NC-SA 许可。
