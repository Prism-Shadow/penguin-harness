## 概述

Agent 完成工作后，用户要决定能否信任结果。收尾的总结写明查过了什么、怎么查的（命令和结果），假设了什么、依据是什么，跳过了什么、为什么跳过。跳过的检查作为下一步提供给用户。

**适用于**

- Agent 完成了一项改动代码、数据或设置的任务。

**不适用于**

- Agent 只回答了问题，什么都没改：改为标明来源（[引用](/patterns/citations)）。

## 用到的组件

- [Trace](/docs/components/trace)：每项检查一行，每组一个小标题。
- [Tool](/docs/components/tool)：每行「已验证」对应的那次调用。
- [Button](/docs/components/button)：胶囊形的下一步按钮。

## 状态

| 状态 | AG-UI 事件 | 界面上显示 | 何时结束 |
|---|---|---|---|
| 已验证 | 本次运行中，通过的检查对应的 `TOOL_CALL_RESULT` | 成功标记、命令、结果 | — |
| 失败 | 本次运行中，没通过的检查对应的 `TOOL_CALL_RESULT` | 失败留在工具调用行里；总结里写明失败 | Agent 修好它 |
| 假设 | 没有对应事件：由 Agent 写在总结里 | 虚线标记，以及依据 | — |
| 已跳过 | 没有对应事件：由 Agent 写在总结里 | 斜线标记，以及原因 | 用户运行它 |

总结本身是 `RUN_FINISHED` 之前最后一段 `TEXT_MESSAGE_START` … `TEXT_MESSAGE_END`。

## 行为规则

1. 改动过东西的一轮，结尾按顺序分三组：已验证、假设、已跳过。空的组不显示。
2. 「已验证」下写明每项检查：命令或操作，以及结果（「运行了 `pnpm test src/auth`：24 个通过」），并链接到对应的工具调用行。
3. 只有本轮运行并通过的检查才算已验证。不要写「我验证过，一切正常」。
4. 「假设」下写明 Agent 认定为真的内容及其依据（「依据 `.env.example`」）。
5. 「已跳过」下列出每项适用但没有运行的检查，并写明原因。不要漏掉跳过的检查。
6. 在总结下方用胶囊按钮提供第一项跳过的检查：点了就运行它，或说明用户需要做什么。
7. 除了通过的检查，标记都用中性颜色：假设和跳过都不是错误。

## 文案

| 时刻 | en | zh |
|---|---|---|
| 分组 | Verified / Assumed / Skipped | 已验证 / 假设 / 已跳过 |
| 已验证 | Ran `{command}`: {result} | 运行了 `{command}`：{result} |
| 假设 | {assumption}, per `{source}` | {assumption}，依据 `{source}` |
| 已跳过 | {check}: {reason} | {check}：{reason} |
| 下一步 | Run {check} | 运行 {check} |

## 参考

- SetProduct，[AI agent UI design patterns](https://www.setproduct.com/blog/ai-agent-ui-design-patterns)：结果中的置信度与缺口。
- Smashing Magazine，[Designing for agentic AI](https://www.smashingmagazine.com/2026/02/designing-agentic-ai-practical-ux-patterns/)：置信度信号。
- Google PAIR，[Guidebook patterns](https://pair.withgoogle.com/guidebook-v2/patterns)：校准信任。仅链接和引用：CC BY-NC-SA。
