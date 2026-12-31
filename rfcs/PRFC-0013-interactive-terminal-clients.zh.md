# PRFC-0013 交互式终端客户端

[English](PRFC-0013-interactive-terminal-clients.md)

- Feature Name: `interactive-terminal-clients`
- Start Date: 2026-12-14
- Category: Harness / Agent
- Related: [PRFC-0015](./PRFC-0015-agent-state.zh.md) "Agent State", [PRFC-0018](./PRFC-0018-amsp.zh.md) "AMSP 与 Agent API", [PRFC-0022](./PRFC-0022-rfc-invariant.zh.md) "RFC Invariant", [PRFC-0024](./PRFC-0024-cli-modules.zh.md) "CLI Modules"

## Summary
[summary]: #summary

PenguinHarness 有两个交互式终端客户端：行式的 readline 对话，以及占满屏幕的终端界面（TUI）。两者都是同一个 Session 的视图，Session 归服务端所有。本 RFC 定义它们共同遵守的约定：何时创建 Session、如何接上正在进行的运行、由谁决定一条消息的去向、怎样回答审批，以及离开意味着什么。

## Motivation
[motivation]: #motivation

在 readline 对话里，正在输入的消息、流式输出和审批问题共用一个光标。这适合管道和简单终端，也保留了终端自己的回滚记录；但如果在 Agent 工作时写消息，输入就会和输出、审批问题互相干扰。全屏客户端把三者分开。

一个 Session 可以同时在几个终端和 Web App 里打开。两个终端客户端若没有共同约定，行为会逐渐不一致，后果也很严重：留下空 Session、内容缺失或重复、关掉窗口就停掉运行，甚至一条正在输入的消息批准了一条命令。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

**交互式终端客户端**是一个人的对话（`source: user`）在终端里长期打开的视图。`penguin run` 这类一次性命令不属于交互式客户端。

`penguin chat` 启动 readline 客户端，`penguin chat --tui` 以相同的选项启动 TUI。是否使用 TUI 由启动它的人决定：不会自动切换过去，它也没有自己的命令名。

TUI 使用终端的备用屏，分为四部分：由它自己滚动的对话、待回答的审批、消息框和一行状态。输出流动时，消息框始终可用。用户可以在一个客户端开始对话，运行途中离开，在 Web App 里批准一次调用，再用另一个客户端回来。

新对话在发出第一条消息之前只是**草稿**。打开客户端又离开，不会在服务端写入任何内容。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 对话归服务端所有

Session、Task、Trace、设置和队列都归服务端所有。客户端只持有一个订阅，以及绘制界面所需的内容。无论运行由谁启动，客户端都会跟随。

Session 随第一条消息创建。如果服务端以明确的理由拒绝这条消息，客户端就删除这个从未运行过的 Session，并把文字还给用户。如果结果未知，例如连接中断，则保留 Session，这样重新发送不会再创建一个。`/clear` 离开当前 Session，并以相同设置打开新的草稿。

### 接上正在进行的运行

客户端先订阅，再读取历史。服务端把历史截断在当前运行之前，并返回该运行的记录和一个游标。客户端显示历史和这次运行，跳过流中游标及之前的记录与状态，但绝不跳过待回答的审批。如果服务端已不再保存这次运行的一部分，或重连后缺少一段流，客户端会说明。

### 发送、停止与离开

每条消息都是一个请求，由服务端在该 Session 的锁内决定它的去向：启动 Task、引导正在运行的 Task，或在队列里等待。客户端从不依据自己上次看到的状态来决定。客户端自己的命令（例如 `/compact`）绝不会当作消息发出。

离开会关闭订阅并还原终端，运行继续进行。`/exit`、输入结束和终端断开都表示离开。只有明确的中断才会停止运行；有审批待回答时，中断只拒绝那次调用，不停止其他内容。

TUI 要求输入和输出都是能理解控制序列的终端。条件不满足时，它会说明原因、指明 `penguin chat`，并在联系服务端之前以失败码结束。

### 回答审批

审批到来时用户可能正在打字，因此两个客户端用同一条规则来回答。答复是单独的一行：输入 `y` 或直接按回车表示批准，输入 `n` 表示拒绝。其他文字都是发给 Agent 的消息，问题保持打开。问题出现前已经开始写的消息，不论内容是什么，回车都先把它发出。

问题在屏幕上、紧挨着空的输入行显示满 0.7 秒之前，任何输入都不会批准。更早的 `y` 或回车是针对之前屏幕上的内容的：客户端会说明这一点并再次询问。问题重新显示、发出了一条消息，或者一个问题被撤回而由另一个取代时，都重新计时。因此，连按两次回车只批准一次调用，发出消息的那次回车不批准任何调用。拒绝不需要等待。在 TUI 里，只有整个调用都显示在屏幕上时，直接按回车才会批准；窗口太矮、放不下问题时，不接受任何答复。

输入来自管道或文件时，没有人看到问题：空行和输入结束都表示拒绝。

问题逐个提出，答复只对应屏幕上的那次调用。问题会显示完整的调用，控制字符以编码形式写出。它从不改动正在写的消息。如果调用在别处得到决定，或其运行结束，问题就会关闭，这个客户端不给出答复。用户离开同样不产生答复。

### 客户端显示什么

客户端显示的一切都来自 [PRFC-0018](./PRFC-0018-amsp.zh.md#映射) 的记录和 Session 的事件。折叠、滚动位置和颜色留在客户端，不为它们给记录增加字段。来自模型或工具的文字在进入终端前会去掉控制序列。只有 Harness 在输出末尾的说明里写明退出码时，客户端才显示它；否则不作任何断言。

## Invariants
[invariants]: #invariants

### 所有客户端共享服务端的同一个 Session

> 无论由哪个[交互式终端客户端](./PRFC-0013-interactive-terminal-clients.zh.md#guide-level-explanation)显示对话，Session、其 Task 与 Trace 仍只归服务端所有。

客户端若自带 Agent 循环或存储，就无法在别处恢复对话、共享审批，也无法在 Session 运行时更新服务端（[PRFC-0015](./PRFC-0015-agent-state.zh.md#guide-level-explanation)）。

### 接上运行时不会悄悄丢失或重复

> 无论客户端[接上](./PRFC-0013-interactive-terminal-clients.zh.md#接上正在进行的运行)时 Session 处于什么状态，每条记录仍至多出现一次，缺口仍会说明。

流式片段不进入 Trace，完整记录才会，所以只有服务端知道历史在哪里结束、运行从哪里开始。

### 离开从不停止运行

> 无论客户端如何结束或失去终端，[运行仍会继续](./PRFC-0013-interactive-terminal-clients.zh.md#发送停止与离开)，只有明确的中断才会停止它。

关掉窗口或断开 SSH 并不代表要取消工作。人们会离开长时间的运行，并期望之后还能找到它。

### 消息的去向由服务端决定

> 无论发送消息时 Session 变为什么状态，仍由服务端[决定](./PRFC-0013-interactive-terminal-clients.zh.md#发送停止与离开)它是启动、引导还是等待。

客户端看到的状态总会稍旧。依据它作决定，会在运行结束的那一刻丢失消息。

### 为消息输入的文字从不批准调用

> 无论审批何时出现，[已开始输入的消息](./PRFC-0013-interactive-terminal-clients.zh.md#回答审批)仍是消息，之后也仍然保留。

消息和答复来自同一个键盘。若这一点被破坏，一个本来要写进消息的按键就可能运行一条没有人允许的命令。

## Drawbacks
[drawbacks]: #drawbacks

两个客户端意味着要测试两套渲染，涉及三个平台上的宽字符、窗口缩放和粘贴。TUI 放弃了终端自己的回滚记录和选择功能，需要自行提供。直接按回车就会批准，所以没看内容就按回车的人也会批准这次调用；0.7 秒只能挡住已经按出去的键。较晚创建 Session，也让一些错误到第一条消息时才出现。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **只保留一个客户端。** 没有 readline，管道、简单终端和原生回滚就没有客户端可用。没有 TUI，输入和输出就继续共用一个光标。
- **审批面板取得焦点，按单键回答。** 它会接走本来要写进消息的按键，还要规定忽略的按键如何处理。需要回车确认的一行只需要那 0.7 秒，而且这正是人们在 readline 里熟悉的规则。
- **只有 `y` 能批准，直接按回车不行。** 它对已经按出去的键要求更少，但在终端里，人们习惯 `[Y/n]` 中直接按回车表示同意；而且连按两遍的 `y` 同样需要等待时间。
- **外部 Agent API。** 客户端断开时它会停止运行，也没有引导功能（[PRFC-0018](./PRFC-0018-amsp.zh.md#并发与中断)）。
- **由客户端对齐历史与流。** 片段在 Trace 里没有对应内容，对齐只能靠猜测。

## Prior art
[prior-art]: #prior-art

- **tmux** 把会话的寿命与连接它的终端分开。
- **Pi** 在输出流动时保持编辑器可用，并区分引导和等待的消息。PenguinHarness 让服务端在两者之间选择。
- **Claude Code、Codex CLI 与 OpenCode** 展示了全屏客户端的好处，也说明人们会怀念终端自己的回滚记录。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- 很长的历史是否应分段加载。
- 哪些 `a2ui` 块值得在终端里提供控件。在此之前，两个客户端都显示其文字形式。
- **非目标**：在 TUI 里配置模型、登录、修改设置或显示统计；在终端进程里运行插件代码（[PRFC-0024](./PRFC-0024-cli-modules.zh.md#invariants)）。

## Future possibilities
[future-possibilities]: #future-possibilities

查看单个子 Agent 自己的对话，以及附带理由的答复，都符合这份约定，无需修改它。

---

## Changes

### v1.0.0

- 初始版本。
