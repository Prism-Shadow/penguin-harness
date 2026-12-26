## 概述

有时只有用户能做的决定会让 Agent 停下来。它在对话里问一个问题，用一行说明为什么卡住，把可能的答案做成选项、最可能的放在最前，留出写其他答案的地方，并写明用户跳过时它会怎么做。

**适用于**

- Agent 停下来等一个决定：用哪个数据库、两种修法选哪种、给某个东西起什么名字。

**不适用于**

- Agent 请求执行某个操作：见[工具审批](/patterns/tool-approval)。
- Agent 自己读代码或运行命令就能找到答案。

## 用到的组件

- [Questionnaire](/docs/components/questionnaire)：问题、选项、自由回答、「跳过」和「继续」，以及数字快捷键。
- [Suggestions](/docs/components/suggestions)：没有卡住的问题时，回答后的一键回复。

## 状态

对应 [AG-UI 事件](https://docs.ag-ui.com/concepts/events)。

| 状态 | AG-UI 事件 | 界面上显示 | 何时结束 |
|---|---|---|---|
| 提问中 | 带 `outcome: { type: "interrupt", interrupts: [...] }` 的 `RUN_FINISHED`，问题放在中断里 | 对话里的问卷；等待计数加一 | 用户回答或跳过 |
| 已回答 | 带着答案继续的 `RUN_STARTED` | 问题收起为用户给出的答案 | — |
| 已跳过 | 不带答案继续的 `RUN_STARTED` | 问题收起为「已跳过」及 Agent 采用的默认值 | — |
| 运行停止 | `RUN_ERROR`，或运行被取消 | 问题写明未回答 | — |

## 行为规则

1. 只在没有答案就无法继续、而 Agent 自己又找不到答案时才提问。
2. 一次只问一个问题。第二个问题等第一个回答后再问，除非两者互不相关且都很简短。
3. 在问题下用一行说明为什么卡住（「`DATABASE_URL` 没有设置，我无法判断」）。
4. 把可能的答案做成 2 到 4 个选项，最可能的放在最前；不明显时各附一句理由。没有证据时不要标「推荐」。
5. 始终留出写其他答案的地方。
6. 「跳过」按钮写明跳过后会怎样：「跳过，用 Postgres」。如果没有答案就做不了任何合理的事，就不提供「跳过」。
7. 在对话里提问，不要弹出对话框挡住对话。用户可能需要回看前面的内容。
8. 问题出现时不抢占焦点；像审批一样计入等待队列。
9. 回答后把问题收起为一行答案，然后继续。

## 文案

| 时刻 | en | zh |
|---|---|---|
| 自由回答 | Something else… | 其他… |
| 跳过 | Skip, {default} | 跳过，{default} |
| 提交 | Continue | 继续 |
| 已回答 | Answered: {answer} | 已回答：{answer} |
| 已跳过 | Skipped. Used {default}. | 已跳过，使用了 {default}。 |
| 未回答 | Not answered. The run stopped. | 未回答，运行已停止。 |

## 参考

- OpenAI，[Apps SDK UI guidelines](https://developers.openai.com/apps-sdk/concepts/ui-guidelines)：用行内卡片处理单个决定。
- CopilotKit，[Human in the loop](https://docs.copilotkit.ai/)：暂停 Agent 向用户提问。
- Smashing Magazine，[Designing for agentic AI](https://www.smashingmagazine.com/2026/02/designing-agentic-ai-practical-ux-patterns/)：升级求助的路径。
- AG-UI，[Events](https://docs.ag-ui.com/concepts/events)：`RUN_FINISHED` 的中断结果。
