## 概述

每条消息都要占用用户的注意力。打扰越大，就越得值得，所以要根据用户需要知道多少、多快知道，来选择消息的形式。按干扰从小到大：什么都不说，让结果自己显现；在相关内容旁边给一条内联提示；放一个作为页面一部分的提示块；弹出一条来了又走的 Toast；挂一条横幅，直到问题解除；或者弹出对话框，在用户回应之前叫停一切。按下面的规则依次判断，以第一条匹配的为准。

**适用于**

- 某个操作完成了、失败了或可以撤销，而用户可能没看到。
- 产品、连接或模型服务商处于某种状态，用户需要知道。
- 页面需要一条常驻说明，比如某个限制或要求。

**不适用于**

- 工具调用在等用户批准：那是对话记录里的一次决定，不是通知。见[工具调用审批](/patterns/tool-approval)。
- 要显示字段的错误：[Field](/docs/components/field) 会把它放在字段下方，第 2 条说明了时机。

## 用到的组件

- [Field](/docs/components/field)：出错字段下方的 `FieldError`。
- [Alert](/docs/components/alert)：放在相关内容旁边的内联提示；用默认样式时就是提示块。
- [Alert](/docs/components/alert#banner) 的 `AlertBanner`：横跨受影响区域顶部的横幅。
- [Toast](/docs/components/toast)：`toast()`、`toast.success()`、`toast.error()` 及其操作按钮。
- [Alert Dialog](/docs/components/alert-dialog)：唯一会挡住页面的消息形式。

## 状态

各种形式按干扰从小到大排列，以及各自停留多久。

| 形式 | 由什么触发 | 停留到 | 关闭按钮 | 操作 |
|---|---|---|---|---|
| 不显示（只播报） | 结果已经可见的操作 | 不显示；由 `role="status"` 区域播报一次 | 无 | 无 |
| 内联提示 | 对页面某一部分的检查 | 问题解决 | 无 | 最多一个小按钮 |
| 提示块 | 页面本身 | 一直存在 | 无 | 最多一个链接 |
| Toast | 在视线之外完成的操作，或后台事件 | 5 秒；带“撤销”时 10 秒；错误或带其他操作时直到手动关闭 | 有 | 一个，最多两个词 |
| 横幅 | 产品、连接或服务商的状态 | 状态解除 | 只有纯信息类才有 | 一个 |
| 警告对话框 | 工作继续前必须做出的决定 | 用户做出决定 | 无，用“取消”代替 | “取消”加一个操作 |

## 行为规则

用第 1 至 7 条选择形式，以第一条匹配的为准。

1. 如果结果在用户正看着的地方已经显现（那一行消失了，开关拨过去了），屏幕上不再添加任何东西，只通过 `role="status"` 区域播报一次。如果操作可以撤销，转到第 6 条。
2. 如果表单字段有误，提交时在该字段下方显示错误。表单错误超过三个时，再在表单顶部放一条列出所有错误的提示。
3. 如果用户必须先做决定工作才能继续，或者下一步会销毁数据，用**警告对话框**。
4. 如果产品的某个状态会一直持续到情况改变（离线、服务商宕机、额度用完、只读模式），在受影响区域的顶部、页头下方放一条**横幅**。
5. 如果问题或结果只属于页面上一直可见的某一部分，在它旁边放一条**内联**提示。
6. 如果操作在视线之外完成、可以撤销，或者后台任务结束了（用户在另一个会话时，Agent 的运行结束了），用 **Toast**。
7. 如果是在这个页面上始终成立的说明，用**提示块**：默认样式的 Alert，没有关闭按钮，也没有操作。

所有形式都适用的规则：

8. 说清楚发生了什么、下一步做什么，不要道歉。操作的动词前后一致：“归档”按钮对应“已归档”。
9. Toast 的标题尽量一行写完，最多不超过三行。只有一个操作，按钮文字最多两个词。细节放在操作后面（“详情”），不要塞进 Toast。
10. Toast 5 秒后关闭，带“撤销”的 10 秒（`duration: 10000`）。错误 Toast 和带其他操作的 Toast 一直保留，直到手动关闭（`duration: 0`）。鼠标悬停或获得焦点时，Toast 暂停计时。
11. 需要在某个字段里修改的错误，或者需要用户做的决定，绝不能放进 Toast：用户还没来得及处理，它就消失了。
12. 仍在持续的状态不要用 Toast。“你已离线”应该是一条横幅，直到重新连上。
13. 每个区域同一时间只显示一条横幅。两条都适用时，显示更严重的那条。
14. 不要叠加同一条消息。它已经在显示时，就更新它（传入 Toast 的 `id`），不要再加一条。
15. 状态色只用在图标上，文字保持正文颜色。错误除了用红色，还要用文字说明是错误。
16. 不要为成功弹出对话框打断用户。没有后续操作的成功，按第 1 条处理或用 Toast。

## 文案

| 场景 | en | zh |
|---|---|---|
| 已归档，可撤销 | Archived `{name}` · Undo | 已归档 `{name}` · 撤销 |
| 后台运行结束 | Run finished in `{session}` · Open | `{session}` 的运行已结束 · 打开 |
| 无法保存 | Couldn't save the settings. Check your connection and try again. · Retry | 无法保存设置。请检查网络连接后重试。 · 重试 |
| 离线横幅 | You're offline. Messages you send now are queued and sent when you reconnect. · Retry now | 你已离线。现在发送的消息会先排队，重新连接后再发出。 · 立即重试 |
| 服务商宕机横幅 | Anthropic isn’t serving Claude Opus 5.5. Sessions that use it are paused. | Anthropic 暂时无法提供 Claude Opus 5.5，使用它的会话已暂停。 |
| 字段错误 | This key was revoked. Create a new one in the OpenRouter console and paste it here. | 这个密钥已被吊销。请在 OpenRouter 控制台新建一个，再粘贴到这里。 |
| 提示块 | Sessions are kept for 30 days after they are archived. | 会话归档后保留 30 天。 |

## 参考

- Carbon Design System，[Notifications](https://carbondesignsystem.com/patterns/notification-pattern/)：通知的类型，哪些常驻、哪些自动关闭，每条最多一个操作、按钮文字不超过两个词，关键消息不自动关闭。
- GitHub Primer，[Notification messaging](https://primer.style/product/ui-patterns/notification-messaging/)：判断流程（成功是否已经显而易见？是不是表单错误？），以及把消息放在操作旁边。
- Atlassian Design System，[Designing messages](https://atlassian.design/foundations/content/designing-messages/)：消息要给出原因和下一步。
- WCAG 2.2，[Timing Adjustable](https://www.w3.org/WAI/WCAG22/Understanding/timing-adjustable.html)：定时关闭的内容可以暂停。
