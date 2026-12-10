## 概述

产品的一部分出问题时，其余部分照常工作。说明哪里出了问题、影响到哪里、还有什么能用；保留用户输入的内容；并提供重试。持续的故障（离线、Provider 无响应）在受影响区域顶部用横幅说明。加载失败的部分就地说明，并提供「重试」。仍然正常的东西，不要被一条错误挡住。

**适用于**

- 网络断开、Provider 或机器没有响应，或者页面中某一部分加载失败而其余部分正常。

**不适用于**

- 某一次操作失败，之后并没有降级：在操作所在的位置告知（见[通知](/patterns/notification-hierarchy)第 5、6 条）。
- 表单字段有误：见[表单](/patterns/forms)。

## 用到的组件

- [横幅 AlertBanner](/docs/components/alert#banner)：持续的故障，横跨受影响区域的顶部。
- `variant="destructive"` 的[提示块 Alert](/docs/components/alert)：加载失败的部分，就地显示，用 `AlertAction` 放「重试」。
- [状态 Status](/docs/components/status)：每个受影响的条目当前的状态（已暂停、离线）；排队的消息用一行次要色文字，而不是状态。
- [Spinner](/docs/components/spinner)：重试进行中时放在「重试」按钮里。
- [Toast](/docs/components/toast)：仅在服务恢复、排队的内容已发出时使用。

## 状态

| 出错的部分 | 在哪里显示 | 仍然能用的 | 何时解除 |
|---|---|---|---|
| 网络（离线） | 应用顶部的警告横幅 | 阅读已加载的全部内容；撰写消息，消息先排队 | 网络恢复；排队的消息发出 |
| 某个 Provider | 使用它的会话上方的警告横幅；这些会话的状态为「已暂停」 | 使用其他 Provider 的所有会话 | Provider 重新响应 |
| 某台机器 | 它所在的行或卡片显示错误和「重试」；它的会话显示「离线」 | 其他所有机器 | 机器重新连接 |
| 页面的某一部分 | 该部分里的危险色内联提示，带「重试」 | 页面其余部分 | 重试成功 |
| 全部（服务端宕机） | 整页错误，带「重试」和下次重试的时间 | 无 | 服务端恢复响应 |

## 行为规则

1. 找到故障影响的最小范围，并在那里显示。以第一条匹配的为准：页面的某一部分，然后是某台机器或某个 Provider，然后是网络，最后是整个服务端。
2. 只有一部分出错时，绝不要把整页换成错误页。已经加载的部分留在屏幕上，照常可用。
3. 持续的故障（离线、Provider 无响应、额度用完）在受影响区域顶部、页头下方放一条 `AlertBanner variant="warning"`。写明原因，并说明还有什么能用、什么在等待。横幅一直保留到故障解除，没有关闭按钮。
4. 加载失败的部分就地显示一条 `Alert variant="destructive"`，大小与该部分一致，用 `AlertAction` 放「重试」。
5. 知道原因时要写明：哪个 Provider、哪台机器、网络。只写「网络错误」不算原因。
6. 保留用户输入的内容。离线时写的消息留在对话里，并用一行次要色文字说明什么时候发出（「重新连接后发送」）；表单保留已填的值。
7. 网络或 Provider 出错时，按逐渐拉长的间隔自动重试（5 秒、10 秒、30 秒，之后每分钟一次）；下次重试在 10 秒以后时，写明还有多久。手动「重试」也始终可用。
8. 重试进行中，Spinner 放在「重试」按钮里，不要盖住整个区域。
9. 故障解除后，横幅和内联错误直接消失，不另行提示。如果有排队的内容已发出，用一条 Toast 说明一次（「已发送 2 条消息」）。
10. 受影响的条目用自己的状态标出（`Status` 已暂停、离线），排队的消息用一行次要色文字标出（「重新连接后发送」），这样即使不看横幅，列表本身也能说明问题。
11. 可能自行恢复的降级用警告色，彻底失败的部分用危险色。同一区域不要两者并用。

## 文案

| 场景 | en | zh |
|---|---|---|
| 离线横幅 | You’re offline. Messages you send now are queued and sent when you reconnect. · Retry now | 你已离线。现在发送的消息会先排队，重新连接后再发出。 · 立即重试 |
| 排队的消息 | Sends when you reconnect | 重新连接后发送 |
| Provider 无响应 | Anthropic isn’t serving Claude Opus 5.5. Sessions that use it are paused. | Anthropic 暂时无法提供 Claude Opus 5.5，使用它的会话已暂停。 |
| 已暂停的会话 | Paused | 已暂停 |
| 部分加载失败 | Couldn’t load the sessions on build-box-02. · Retry | 无法加载 build-box-02 上的会话。 · 重试 |
| 下次重试 | Trying again in 30 s · Retry now | 30 秒后重试 · 立即重试 |
| 恢复 | 2 messages sent | 已发送 2 条消息 |

## 参考

- GitHub Primer，[Degraded experiences](https://primer.style/product/ui-patterns/degraded-experiences/)：保持正常部分可用，消息范围限于受影响区域，系统级问题用横幅，局部问题用内联消息。
- Carbon Design System，[Notifications](https://carbondesignsystem.com/patterns/notification-pattern/)：持续到问题解决的常驻通知。
- GOV.UK Design System，[Service unavailable pages](https://design-system.service.gov.uk/patterns/service-unavailable-pages/)：说明什么不可用、何时恢复、期间可以做什么。
