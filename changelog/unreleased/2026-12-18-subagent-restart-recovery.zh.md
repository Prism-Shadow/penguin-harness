# 服务端重启后，后台子 Agent 仍会回报结果

- **Date:** 2026-12-18
- **Type:** fix
- **Scope:** `core`, `library/trace`, `library/platform`, `library/session`, `web`
- **PR:** [#2312](https://github.com/Prism-Shadow/penguin-harness/pull/2312)

[English](2026-12-18-subagent-restart-recovery.md)

子 Agent 现在只靠 Trace 即可完整恢复。此前服务端重启会丢掉后台子 Agent 的完成回报：子 Agent 还在运行，或回报尚在内存中等待投递，父 Agent 因此一直等下去，智能体徽标也一直显示运行中。现在父 Session 重新装载时，先从自己的 Trace 读出它仍认为在运行的子 Agent，再对其中已不在运行的，按子 Agent 自己的 Trace 补发最后一轮的结果：跑完的带上回答；被中断的注明已中断、尚未送达的插话已丢失，并说明可用 `input_subagent` 续跑。回报在送达时写入 Trace，因此不会重复投递。重启前拿到的 `subagent_id` 重启后仍指向同一个子 Session。

对话中的子 Agent 条、智能体面板与调用拓扑图现在只在服务端报告子 Agent 正在运行时才显示运行中；被重启中断的子 Agent 不再显示运行中，无论父对话此前怎么描述它。
