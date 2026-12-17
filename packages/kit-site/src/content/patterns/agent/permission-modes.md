## Summary

A permission mode decides how much the agent does without asking. The mode sits beside the composer, where the person sees it before every send and changes it with a click or Shift+Tab. Each mode says in one line what it still asks about. In Auto-review, a model checks each call: what it lets through is marked as such, what it blocks says why and can be allowed once, and every decision is kept in a list to check later.

**Use when**

- An agent can run tools, and the person chooses how often to be asked.

**Don’t use when**

- You are designing the question for one call: see [Tool approval](/patterns/tool-approval).
- You are writing the rules that always allow or deny a command: see [Permission Rule](/docs/components/permission-rule).

## Components used

- [Prompt Input](/docs/components/prompt-input) with `PromptInputButton`: the mode, beside the composer.
- [Dropdown Menu](/docs/components/dropdown-menu): the modes, each with its one line.
- [Kbd](/docs/components/kbd): Shift+Tab.
- [Tool](/docs/components/tool): a call auto-review let through or blocked, with the outcome line.
- [Button](/docs/components/button) as a pill: Allow once.

## States

What the person sees in each state, keyed to the [AG-UI events](https://docs.ag-ui.com/concepts/events) that drive it.

| State | AG-UI events | On screen | Ends when |
|---|---|---|---|
| Mode set | `RunAgentInput.state` on each run | The mode’s name beside the composer | The person changes it |
| Allowed by the mode | `TOOL_CALL_END`, `TOOL_CALL_RESULT` | The call runs; nothing extra | – |
| Allowed by auto-review | `TOOL_CALL_END`, `CUSTOM` (`name: "auto_review"`), `TOOL_CALL_RESULT` | The call, with “Allowed by auto-review” under it | – |
| Blocked by auto-review | `TOOL_CALL_END`, `CUSTOM` (`name: "auto_review"`) | The call denied, the reason, and Allow once | The person allows it, or the agent moves on |
| Review unsure | `RUN_FINISHED` with an interrupt | The usual approval question | The person decides |
| Paused after blocks | `RUN_FINISHED` with an interrupt | “Auto-review blocked 3 calls in a row. Check them before going on.” | The person continues |

## Behaviour rules

Modes:

1. Offer these modes, from least to most freedom: Always ask, Allow reads, Allow edits, Auto-review, Allow all.
2. Show the current mode beside the composer at all times. Change it there, by menu or Shift+Tab (next mode).
3. Under each mode’s name, one line says what it still asks about.
4. A mode changes which calls ask. It never overrides a deny rule; say so in Allow all.
5. Switching to Allow all asks once for a confirmation in the session; switching down never does.

Auto-review:

6. Before each call, a separate model checks it against the person’s request and the project. It lets through, blocks, or asks the person when unsure.
7. Mark every call it let through: “Allowed by auto-review”. Never make it look like the person allowed it.
8. When it blocks a call, say why in one sentence, tell the agent, and offer “Allow once” for that call. Never offer a wider mode from the block.
9. After 3 blocks in a row, or 20 in a session, pause the run and ask the person to check them.
10. Keep every decision (allowed and blocked) in a list in the session, with the call, the decision and the reason. Blocked rows offer Allow once.

## Copy

| Moment | en | zh |
|---|---|---|
| Modes | Always ask / Allow reads / Allow edits / Auto-review / Allow all | 总是询问 / 放行只读 / 放行编辑 / 自动审查 / 全部放行 |
| Always ask | Asks before every call, reads included. | 每次调用前都先问，读取也问。 |
| Allow reads | Reads without asking; asks before edits and commands. | 读取不问，编辑和运行命令前先问。 |
| Allow edits | Edits project files without asking; asks before commands. | 编辑项目文件不问，运行命令前先问。 |
| Auto-review | Asks only when a model flags a call as risky. | 只有模型判定有风险时才问。 |
| Allow all | Asks about nothing. Deny rules still apply. | 什么都不问，拒绝规则仍然生效。 |
| Shortcut | ⇧Tab next mode | ⇧Tab 切换到下一个模式 |
| Allowed | Allowed by auto-review | 已由自动审查放行 |
| Blocked | Blocked by auto-review: it sends `.env` to an unknown host. | 已被自动审查拦截：它会把 `.env` 发到未知主机。 |
| Allow once | Allow once | 仅本次允许 |
| Paused | Auto-review blocked 3 calls in a row. Check them before going on. | 自动审查连续拦截了 3 次调用，请先检查再继续。 |

## References

- Claude Code, [Permission modes](https://code.claude.com/docs/en/permission-modes): modes shown in the status line, Shift+Tab to cycle.
- Claude Code, [Auto mode](https://code.claude.com/docs/en/auto-mode): a classifier checks each call; “Blocked by auto mode”; a Recently blocked tab in `/permissions` where `r` retries.
- Visual Studio Code, [Approvals](https://code.visualstudio.com/docs/agents/run/security): Manual permissions, Assisted permissions and Allow all.
- Cursor, [Agent autonomy and auto-review](https://cursor.com/blog/agent-autonomy-auto-review): a classifier reviews actions that need judgment before they run; some blocks interrupt the person.
