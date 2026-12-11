## 概述

权限模式决定 Agent 不问就能做多少。模式放在输入框旁边，用户每次发送前都看得到，点一下或按 Shift+Tab 就能切换。每个模式用一行字说明它还会问什么。在自动审查模式下，由一个模型检查每次调用：它放行的要标明，它拦截的要说明原因并能「仅本次允许」，每个决定都记在列表里供之后检查。

**适用于**

- Agent 能运行工具，用户要选择被询问的频率。

**不适用于**

- 你在设计单次调用的提问：见[工具审批](/patterns/tool-approval)。
- 你在写始终允许或拒绝某条命令的规则：见[权限规则 Permission Rule](/docs/components/permission-rule)。

## 用到的组件

- [Prompt Input](/docs/components/prompt-input) 和 `PromptInputButton`：输入框旁的模式。
- [Dropdown Menu](/docs/components/dropdown-menu)：模式列表，每个带一行说明。
- [Kbd](/docs/components/kbd)：Shift+Tab。
- [Tool](/docs/components/tool)：自动审查放行或拦截的调用，以及结果行。
- 胶囊形 [Button](/docs/components/button)：「仅本次允许」。

## 状态

每个状态下用户看到什么，对应驱动它的 [AG-UI 事件](https://docs.ag-ui.com/concepts/events)。

| 状态 | AG-UI 事件 | 界面上显示 | 何时结束 |
|---|---|---|---|
| 模式已设 | 每次运行的 `RunAgentInput.state` | 输入框旁的模式名称 | 用户切换 |
| 被模式放行 | `TOOL_CALL_END`、`TOOL_CALL_RESULT` | 调用直接运行，不加说明 | – |
| 被自动审查放行 | `TOOL_CALL_END`、`CUSTOM`（`name: "auto_review"`）、`TOOL_CALL_RESULT` | 调用下方显示「已由自动审查放行」 | – |
| 被自动审查拦截 | `TOOL_CALL_END`、`CUSTOM`（`name: "auto_review"`） | 调用被拒，附原因和「仅本次允许」 | 用户允许，或 Agent 继续 |
| 审查拿不准 | 带中断结果的 `RUN_FINISHED` | 常规的审批提问 | 用户决定 |
| 多次拦截后暂停 | 带中断结果的 `RUN_FINISHED` | 「自动审查连续拦截了 3 次调用，请先检查再继续。」 | 用户继续 |

## 行为规则

模式：

1. 按放手程度从低到高提供这些模式：总是询问、放行只读、放行编辑、自动审查、全部放行。
2. 当前模式一直显示在输入框旁，也在那里切换：用菜单，或按 Shift+Tab 切到下一个。
3. 每个模式名称下用一行字说明它还会问什么。
4. 模式只改变哪些调用要询问，绝不覆盖拒绝规则；在「全部放行」里写明这一点。
5. 切到「全部放行」时，本会话内确认一次；往低切换从不确认。

自动审查：

6. 每次调用前，由另一个模型对照用户的请求和项目检查它：放行、拦截，或拿不准时询问用户。
7. 它放行的每次调用都标明「已由自动审查放行」，绝不让它看起来像是用户允许的。
8. 它拦截一次调用时，用一句话说明原因，告知 Agent，并为这次调用提供「仅本次允许」。绝不从拦截处引导用户换到更宽的模式。
9. 连续拦截 3 次，或一个会话里累计 20 次，就暂停运行，请用户检查。
10. 每个决定（放行和拦截）都记在会话的列表里，写明调用、决定和原因。被拦截的条目提供「仅本次允许」。

## 文案

| 场景 | en | zh |
|---|---|---|
| 模式 | Always ask / Allow reads / Allow edits / Auto-review / Allow all | 总是询问 / 放行只读 / 放行编辑 / 自动审查 / 全部放行 |
| 总是询问 | Asks before every call, reads included. | 每次调用前都先问，读取也问。 |
| 放行只读 | Reads without asking; asks before edits and commands. | 读取不问，编辑和运行命令前先问。 |
| 放行编辑 | Edits project files without asking; asks before commands. | 编辑项目文件不问，运行命令前先问。 |
| 自动审查 | Asks only when a model flags a call as risky. | 只有模型判定有风险时才问。 |
| 全部放行 | Asks about nothing. Deny rules still apply. | 什么都不问，拒绝规则仍然生效。 |
| 快捷键 | ⇧Tab next mode | ⇧Tab 切换到下一个模式 |
| 放行 | Allowed by auto-review | 已由自动审查放行 |
| 拦截 | Blocked by auto-review: it sends `.env` to an unknown host. | 已被自动审查拦截：它会把 `.env` 发到未知主机。 |
| 仅本次允许 | Allow once | 仅本次允许 |
| 暂停 | Auto-review blocked 3 calls in a row. Check them before going on. | 自动审查连续拦截了 3 次调用，请先检查再继续。 |

## 参考

- Claude Code，[Permission modes](https://code.claude.com/docs/en/permission-modes)：模式显示在状态栏，Shift+Tab 循环切换。
- Claude Code，[Auto mode](https://code.claude.com/docs/en/auto-mode)：由分类器检查每次调用；“Blocked by auto mode”；`/permissions` 的 Recently blocked 标签页里按 `r` 重试。
- Visual Studio Code，[Approvals](https://code.visualstudio.com/docs/agents/run/security)：Manual permissions、Assisted permissions 和 Allow all。
- Cursor，[Agent autonomy and auto-review](https://cursor.com/blog/agent-autonomy-auto-review)：分类器在需要判断的操作运行前审查它们；部分拦截会转为打断用户。
