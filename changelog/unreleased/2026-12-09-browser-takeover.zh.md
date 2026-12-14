# 从 Agent 手中接管浏览器，再交还给它

- **Date:** 2026-12-09
- **Type:** feature
- **Scope:** `server`, `web`, `cli`, `skills`, `browser-extension`
- **PR:** [#2113](https://github.com/Prism-Shadow/penguin-harness/pull/2113)

[English](2026-12-09-browser-takeover.md)

Agent 在一轮中使用浏览器时，它用到的标签页都归它操作，页面不会再意外接收用户的点击、滚动与按键。用户
可以随时接管，操作完再交还；在此期间 Agent 会等待，而不是和用户争抢页面。

## 细节

- **回合租约。** Agent 在一轮中的第一条浏览器命令会占用其 Session 用到的所有标签页，每条命令续期，直到
  这一轮结束、Session 停止或空闲 30 秒（用户接管期间不因空闲结束）。用户切换标签页时，`--tab active`
  仍指向 Agent 的标签页；工具栏上的 Agent 图标在两条命令之间不再熄灭。
- **内置浏览器。** 页面上画出 Agent 的指针，旁边有简短标签说明它在做什么。页面上覆盖一层遮罩，拦下用户的
  指针操作，服务器也会忽略用户的按键（`Input.setIgnoreInputEvents`，在 Agent 每次输入前后解除），页面底部
  有**接管**按钮。用户接管后遮罩消失，工具栏显示**交还给 Agent**。
- **用户的 Chrome。** 扩展在被占用的标签页上拦截用户输入，并在整个回合内保持调试器连接。**接管**与
  **交还给 Agent** 位于扩展弹窗和浏览器面板中该标签页的卡片上。在机器上，租约跟随机器的活动，其命令同样
  返回 `user_in_control`。
- **设置。** **插件 › 浏览器自动化**中的 **Agent 操作浏览器时允许我操作**，默认关闭；打开后不再拦截用户
  输入，指针和租约保留。它按用户保存，Agent 的 token 不能更改。
- **API。** `GET`/`PUT /api/builtin-browser/user-input`（`{allowWhileDriving}`）和
  `POST /api/builtin-browser/tabs/:tab/control`（`{to: "user" | "agent"}`），两者都只接受已登录的本人；
  新增 `builtin_browser_control` 事件和状态中的 `leases`。用户接管期间，Agent 的浏览器命令返回 `409`
  `user_in_control`。原始的 `penguin browser cdp Input.setIgnoreInputEvents` 会被拒绝（`cdp_refused`）。
- **CLI 与 Skill。** `penguin browser status` 打印 `control: agent (you)` 或 `control: user`。
  browser-automation Skill 让 Agent 在遇到 `user_in_control` 时说明需要什么并等待，并在遇到验证码、两步
  验证码或付款确认时请用户接管。
- **插件样式。** Web App 的样式表现在包含只在插件 Web 代码中出现的 Tailwind 类；此前这类类名（例如存储
  明细中的）不生效。
