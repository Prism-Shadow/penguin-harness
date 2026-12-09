## 概述

状态由形状和文字组成，颜色只放在形状上。每种状态都有自己的图标，不靠颜色也能分开；每种状态只用一个词，出现在哪里都一样。运行中的工作保持安静；颜色留给需要人处理的事：等待审批、失败。分组显示其中最紧急的状态，需要人处理的事不会藏在折叠的行里。

**适用于**

- 会话、运行、机器、任务等条目有用户需要一眼扫到的状态。

**不适用于**

- 告知发生了什么的消息：见[通知](/patterns/notification-hierarchy)。
- 没有状态、只是未读数量：用带数字的徽标。

## 用到的组件

- [状态 Status](/docs/components/status)：`status`（`running`、`pending`、`success`、`warning`、`error`、`stopped`、`idle`），用组件自带的词或自己的词；文字已经说明状态时，旁边用 `variant="dot"`。
- [徽标 Badge](/docs/components/badge)：标签页上不带状态的未读数量。
- [Spinner](/docs/components/spinner)：只在 Status 的运行中状态里使用，不单独表示状态。

## 状态

| 状态 | `status` | 图标 | 颜色 | 文字（en / zh） |
|---|---|---|---|---|
| 运行中 | `running` | Spinner | 安静（次要色；圆点样式为冰川蓝，以免看成已停止） | Running / 运行中 |
| 等待用户处理 | `pending` | 沙漏 | 警告色 | Waiting for approval / 待审批 |
| 需要处理 | `warning` | 三角形 | 警告色 | Needs attention / 需要处理 |
| 失败 | `error` | 八边形 | 危险色 | Failed / 失败 |
| 已完成 | `success` | 对勾 | 成功色 | Completed / 已完成 |
| 已停止、暂停或离线 | `stopped` | 方块 | 次要色 | Stopped / 已停止；Paused / 已暂停；Offline / 离线 |
| 排队等网络恢复 | `pending` | 沙漏 | 警告色 | Sends when you reconnect / 重新连接后发送 |
| 未开始 | `idle` | 虚线圆 | 次要色 | Not started / 未开始 |

## 行为规则

1. 用 `Status` 表示状态：图标加文字。不要只靠颜色（彩色圆点、彩色文字、整行着色）。
2. 颜色只放在图标上，文字保持所在行的次要色（DESIGN.md §Color）。
3. 运行中的工作保持安静：`running` 不用状态色。颜色留给需要人处理的状态（`pending`、`warning`、`error`），`success` 只在「完成」本身是新消息时才着色。
4. 同一状态在各处用同一个词：行、分组、徽标、筛选、通知。词取自上表。`pending` 要把这个词作为 children 传入：组件默认的是更短的「等待中」。
5. 分组（Project、机器、折叠的列表）显示其中最紧急的状态，顺序为：`pending`、`error`、`warning`、`running`、`stopped`、`success`、`idle`。并写明处于该状态的条目数量（「1 项待审批」）。
6. 只有仍在变化的状态才有动画：`running` 的 Spinner。其他状态都不闪烁、不脉动。
7. 只有旁边的文字已经说明状态，或空间放不下图标时，才用圆点样式；单独出现的圆点要设置 `aria-label`。
8. 列表和分组里都不要把状态做成实心徽标；徽标只用于标签页上的未读数量。
9. 用户正看着时状态发生变化，原地更新，不加动画；只有需要人处理的状态（`pending`、`error`）才通过 `role="status"` 区域播报。

## 文案

| 状态 | en | zh |
|---|---|---|
| 运行中 | Running | 运行中 |
| 等待 | Waiting for approval | 待审批 |
| 分组汇总 | 2 waiting for approval | 2 项待审批 |
| 失败 | Failed | 失败 |
| 已完成 | Completed | 已完成 |
| 已暂停 | Paused | 已暂停 |
| 机器 | Online · Offline · Update needed | 在线 · 离线 · 需要更新 |

## 参考

- Carbon Design System，[Status indicators](https://carbondesignsystem.com/patterns/status-indicator-pattern/)：形状、颜色和文字一起使用；不只靠颜色；严重程度的顺序。
- GitHub Primer，[Notification messaging](https://primer.style/product/ui-patterns/notification-messaging/)：在上下文中显示状态，默认保持安静。
- WCAG 2.2，[Use of Color](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html)。
