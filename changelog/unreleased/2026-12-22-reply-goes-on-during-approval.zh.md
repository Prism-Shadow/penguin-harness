# 工具调用等待审批时，模型的回复继续输出

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `core`, `amsp`, `web`, `cli`, `library/session`, `library/agent`, `library/trace`, `ui`, `docs`
- **PR:** [#2368](https://github.com/Prism-Shadow/penguin-harness/pull/2368)

[English](2026-12-22-reply-goes-on-during-approval.md)

等待用户或 pre-tool-use 钩子答复的工具调用，不再拖住它所在的回复。模型在它之后写出的文本和调用立即显示，模型写完时请求即告结束。此前回复会停在这个调用上，直到答复到来：用户 2 秒后作答，调用之后的文本就晚到 2 秒。

## 细节

- 调用仍按次序逐个决定；调用先于其决策落盘，决策先于工具启动落盘；下一次请求仍等待全部调用的结果。获批的调用立即开始执行，回复仍在输出时也是如此。
- `approval_decision` 现在可能出现在所属请求的 `request_end` 之后。[消息流与顺序](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/docs/content/message-flow.zh.md)列出了全部顺序保证。
- 请求失败时仍在等待的调用随之作废：不再决定、不执行，也不告诉重试的请求，由重试产生自己的调用。失败前已经获批的调用会执行到结束，结果交给重试。
- 运行被停止时仍在等待的调用，各有一条输出记录在案，说明它从未执行。下一次运行把这条输出交给模型，重启之后也一样。此前停在询问处的调用会被说成执行中被打断，Trace 中也没有它的输出。
- 在 Web App 中，跟随最新内容的对话会停在等待答复的询问处，使其保持可见，回复在其下方继续输出；点按「回到最新消息」按钮可查看最新文本。作答后对话回到底部。
- 不再有人等待答复的询问会被撤回：请求失败、运行被停止，或已在另一个客户端作答。Web App 撤下对应的卡片；`penguin chat`、`run`、`input` 关闭提示；SDK 宿主通过审批回调第二个参数中新增的 `signal` 得知。重新连接后，终端对同一个询问只问一次，不再问两次。
- 使用 `@prismshadow/amsp` 编写的客户端在 `onApproval` 的第三个参数中得到同样的 `signal`；即使被撤回的询问始终无人作答，也会继续询问重试的调用。
- `@prismshadow/amsp/records` 导出判断调用是否结束的规则（`endsCall`、`endsQuestion`、`neverRan`），供自行记录未结束调用的客户端使用。
- pre-tool-use 钩子的答复无法读取时，只有该调用失败，模型会读到错误；此前会结束整次运行。
- 输出速度与 API 用时只扣除真正拖住回复的审批等待，Web App、Trace 分析与 Session 累计值口径一致。见[向后兼容](2026-12-22-backward-compatibility.zh.md)。
