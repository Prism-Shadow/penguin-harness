# PRFC-0013 交互式终端客户端

[English](PRFC-0013-interactive-terminal-clients.md)

- Feature Name: `interactive-terminal-clients`
- Start Date: 2026-12-14
- Category: Harness / Agent
- Related: [PRFC-0015](./PRFC-0015-agent-state.zh.md) "Agent State", [PRFC-0018](./PRFC-0018-amsp.zh.md) "AMSP 与 Agent API", [PRFC-0022](./PRFC-0022-rfc-invariant.zh.md) "RFC Invariant", [PRFC-0024](./PRFC-0024-cli-modules.zh.md) "CLI Modules"

## Summary
[summary]: #summary

本 RFC 定义 PenguinHarness **交互式终端客户端**的共享设计契约，覆盖既有的行式 readline REPL 与新的原生终端界面（TUI）。两个客户端都是服务端持有的同一个 Session、Task 与 Trace 之上的可互换视图，都不内嵌 Agent 循环，也不维护平行的会话存储。契约确立延迟创建 Session、附着截断与断层提示、分离与中止解耦、服务端在单 Session 锁下裁定提交、审批聚焦时保留草稿、基于封闭 AMSP 记录派生呈现，以及遵循 [PRFC-0024](./PRFC-0024-cli-modules.zh.md#invariants) 的扩展归属。

## Motivation
[motivation]: #motivation

既有的行式 readline REPL（`penguin chat`）向终端主滚屏缓冲区追加输出，适合线性回读、极简或 `dumb` 终端、管道调用与原生拖选复制，但在长工具输出、运行中编辑草稿与嵌套子 Agent 争抢同一光标时显得吃力。原生 TUI 通过受控视口、流式输出期间持续可编辑的多行输入框、可折叠块与独立审批焦点层补足这些交互需求，同时保留 readline 以维持原生滚屏与受限终端工作流。

由于一个 PenguinHarness Session 可以同时跨越多个终端、SSH 断连与 Web App，若缺少统一的客户端契约，引入原生 TUI 很容易长出相互漂移的状态机并触发典型故障：打开即退出留下空 Session、附着时漏行或重复、断连误杀运行中的服务端任务、提交时客户端竞态、审批冲毁未发出草稿，以及终端样式字段渗入 AMSP 记录。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

**交互式终端客户端**是面向人的长驻对话终端面（`source: user`），区别于一次性 CLI 命令（`penguin run`、`penguin session input`、`penguin session log`）。PenguinHarness 提供 readline 与原生 TUI 两种对等形态，均按 [PRFC-0024](./PRFC-0024-cli-modules.zh.md#guide-level-explanation) 作为构建固定的显式 CLI 入口手动启动。`penguin tui`、其别名 `penguin cli` 以及 `penguin chat --tui` 启动原生 TUI；不带该选项的 `penguin chat` 启动 readline，保持行式与管道兼容。各入口接受相同的选项。TUI 占满终端的备用屏，自行滚动对话内容，退出时还原原来的屏幕。由于 Session、Task 与 Trace 全归服务端所有，用户可以在 readline 发起对话、在 Task 运行途中分离、在 Web App 批准工具调用，再于原生 TUI 附着同一 Session，全程无需转换。

新建交互式客户端时先进入**创建前草稿态**：解析默认配置（处于运行中 Harness Session 内时继承未显式指定的调用方设置）并做只读模型就绪检查，但不向服务端写入任何数据；首条消息发出前退出不会留下空 Session，重开对话则分离当前会话并回到干净草稿态。Task 运行期间，用户输入直接交由服务端裁定为引导或后续排队，异步审批接管焦点而不碰草稿，退出仅分离而不打断服务端任务，唯有显式中断才中止运行。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 服务端权威与延迟创建

服务端是 Session 身份、Workspace 绑定、活跃模型二元组、思考等级、审批模式、沙盒上限、Task 执行、Trace 持久化及运行时队列（待处理审批、引导与后续消息）的唯一权威。交互式客户端创建普通用户对话（`source: user`，另行记录 CLI 创建来源），无论由哪一端启动运行都持续跟随，跨兼容的服务端热更新存活（[PRFC-0015](./PRFC-0015-agent-state.zh.md#guide-level-explanation)），并在未运行会话原地切模型换发新 id 时迁移订阅。首条消息之前，客户端仅做只读查询、在本地调整草稿配置，并拒绝要求已有对话的操作。Session 于首条消息落库：若服务端明确因客户端或配置问题拒绝，客户端删除该从未运行过的空 Session 并还原草稿与未发文本；若遭遇结果不明的传输或服务端故障，则保留该 Session 以免重试建出重复会话。`/clear` 仅分离当前会话而不中止服务端任务，并沿用原配置进入新的创建前草稿态。

### 附着截断与重同步

附着既有 Session（无论闲置、运行中或压缩中）遵循**先订阅、后读历史**：先建立实时流并等待初始状态快照及待处理审批，再以服务端的按运行截断形式读取历史。服务端将 Trace 严格截断在当前运行开始之前，同时返回当前运行的有界折叠快照（若发生淘汰则明示省略条数）以及绑定频道 epoch 的截断游标。客户端渲染截断历史与当前运行快照，并在同一频道 epoch 内跳过游标及之前的记录帧与状态快照，但绝不抑制非状态类控制事件（如待处理审批）；频道 epoch 变更后的帧直接放行。断线重连时，若服务端有界缓冲仍覆盖窗口则无损补发；若因淘汰或 epoch 变化收到重同步信号，客户端应向用户明示记录存在断层，而非假装连续。收到重同步后是否重新执行完整附着由客户端按需选择，并非协议强制要求。

早于按运行截断形式的服务端无法把当前运行与历史分开。此时客户端按该服务端返回的内容渲染历史，从此处起跟随实时流，并告诉用户：该服务端不支持接续正在进行的运行，需要升级。这种情况下，交界附近的记录可能缺失或重复。

### 生命周期与提交裁定

客户端生命周期与 Task 生命周期严格解耦。分离（`/exit`、`/quit`、EOF、终端挂断或 TUI 分离操作）只关闭本地订阅并还原已启用的终端模式，服务端活跃任务继续运行并可随时恢复。中止必须由显式停止意图触发，仅停止主 Session 的当前运行（拒绝主 Session 待审批调用，独立运行的后台子 Agent 维持各自生命周期）；审批提示期间触发中断只拒绝该次审批，绝不中止 Task。TUI 要求 stdin 与 stdout 都是终端，并且终端能理解控制序列。没有 TTY 或 `TERM=dumb` 时，它在 stderr 说明原因并以失败退出码结束，此前不联系服务端，也不输出控制序列。在 `dumb` 终端上，提示会指明 `penguin chat`；TUI 不会自行改用 readline。管道与极简终端由 readline 服务，它在 `dumb` 终端上不输出颜色与提示符标记。所有对话提交均由服务端在单 Session 互斥锁下原子裁定：闲置时启动新 Task；运行中于回合边界注入引导（支持显式运行中模式的客户端亦可指定排队或打断发送）；压缩中或收尾阶段则排入有界后续队列。未及送达的引导由服务端显式退回呈现而非静默丢弃。在两个客户端中，控制指令（如 `/goal`、压缩、切模型）都绝不变成引导文本：客户端在运行期间无法执行的控制指令会被拒绝并给出提示。readline 在运行期间拒绝除 `/exit` 与 `/quit` 外的全部控制指令，在提示中写明被拒绝的是哪一条，对管道输入也是如此。两个客户端用同一条规则识别它们共有的控制指令。没有指明该客户端任何控制指令的一行，例如路径或未知命令，是消息文本。

### 审批焦点与草稿保留

工具审批（含携带 `origin` 的嵌套子 Agent 调用）会异步到达同一条复用键盘流。进入审批提示时，客户端须隔离焦点并完整保留当前草稿（文本、光标位置与多行粘贴内容），审批结束后原样恢复编辑。并发审批在终端侧严格串行，确保每次决定准确绑定目标工具调用；若其他表面或一次中止抢先结算了该审批，终端安静收敛且不打扰草稿。为消息键入的文字不得成为审批答复。在两个客户端中，Enter 都表示允许：readline 把空行视为同意，TUI 的审批面板打开时已选中允许项。该面板取得焦点时，为草稿键入的按键可能仍在途中。因此在面板出现后的短暂时间内，TUI 忽略用于选择和确认的按键。每个被忽略的按键都会让这段时间重新开始，因此继续输入的人不会误答；固定上限则避免卡住的按键永远挡住答复。被忽略的按键既不进入审批，也不进入草稿。中断键立即拒绝，因为无意的拒绝不会执行任何操作。队列中后续的每个审批都同样等待，两个审批之间焦点也不会回到输入框；如果下一个审批没有在短时间内出现，输入框就会恢复。在终端上，readline 只把明确的同意或空行视为允许。在问题出现后的短暂时间内输入的，两者都不算数；空行如果可能是此前已开始的消息的结尾，也不算数。这时 readline 会说明情况并重新询问，并在问题得到答复后把文字还给消息。明确的拒绝立即生效。通过管道输入时，每一行都是答复。通过审批键或提示焦点下的中断进行的显式拒绝仅拒掉该次工具调用。遇 EOF、终端挂断或分离时，两个客户端都绝不代为合成审批答复，决定留给服务端或其他已附着客户端。

### 派生呈现与扩展归属

AMSP 记录保持封闭词汇表（[PRFC-0018](./PRFC-0018-amsp.zh.md#映射)）：绝不为终端样式、布局、折叠或 TUI 界面元素新增记录类型、负载字段或枚举值。客户端仅依据既有 AMSP 记录与 Session 控制事件在本地派生工具预览、diff 着色、折叠、Task 终态、Token 与上下文统计、基于 `origin` 的子 Agent 视图以及 `a2ui` 回退或终端控件，展示开关、滚动位置与主题均保留在客户端私有状态中。

命令的执行结果是关于运行的数据，所有读取方都用得上：退出码、终止它的信号、是否转入后台、进程 ID，以及截断前的输出大小。客户端可以展示这些事实，但只能取自结构化记录，因为从截断后的输出里分不清真实的退出码和程序自己打印的相同文字。它们的位置是该命令 `tool_call_output` 上的一个可选字段，仅供观察，绝不发给模型。记录不带该字段即表示结果未知，客户端绝不把它显示为退出码 0。该字段扩充了封闭词汇表，因此需要修订 [PRFC-0018](./PRFC-0018-amsp.zh.md#映射)，由修订定义该字段，并决定 `tool_result.done` 是否同样携带。本 RFC 只指出需要这项修订，不在此处作出。

命令与扩展归属遵循 [PRFC-0024](./PRFC-0024-cli-modules.zh.md#invariants)：交互入口注册为构建固定的 CLI 命令，两个客户端都不在运行时向终端进程加载插件代码，服务端已安装插件的命令经服务端命令 API 执行，Agent 级扩展（Skill、`/goal` 等钩子包、输入框提示钩子模式与 MCP 工具）均从服务端按数据读取并在服务端执行。

## Invariants
[invariants]: #invariants

### 所有客户端共享服务端持有的单一 Session

> 无论[交互式终端客户端](./PRFC-0013-interactive-terminal-clients.zh.md#guide-level-explanation)以行式 REPL 还是原生 TUI 运行，Session、其 Task 与其 Trace 仍只归服务端所有，客户端不维护平行会话存储，也不内嵌 Agent 循环。

readline、原生 TUI 与 Web App 是同一场对话的对等视图。在进程内嵌循环或私有存储会破坏跨端恢复、共享审批以及热更新存活（[PRFC-0015](./PRFC-0015-agent-state.zh.md#guide-level-explanation)）。

### 附着在服务端截断点切分历史与实时流

> 无论附着时 Session 处于何种状态，只要服务端提供按运行截断形式，先订阅后读取并应用服务端的[附着截断](./PRFC-0013-interactive-terminal-clients.zh.md#附着截断与重同步)，仍保证跨交界处的每条记录至多呈现一次，且绝不静默遗漏。

流式分片（`partial_*`）不落盘而完整记录会写入 Trace，唯有服务端的按运行快照与绑定 epoch 的游标能干净切分历史与实时流；超出回放缓冲时的省略条数与重同步断层则须明示而非掩盖。

### 分离永不中止，中止必为显式请求

> 无论交互式终端客户端如何退出或丢失终端，[分离](./PRFC-0013-interactive-terminal-clients.zh.md#生命周期与提交裁定)仍保持服务端活跃 Task 继续运行，唯有显式中断请求才会中止 Task。

关闭窗口或 SSH 断线并不表达取消意图。破坏这条契约会让交互式对话退化成易断的一次性流，误杀用户预期稍后恢复或转到其他端继续的长任务。

### 提交由服务端在 Session 锁下裁定

> 无论交互式终端客户端提交输入时 Session 正经历何种状态切换，服务端仍在[单 Session 锁](./PRFC-0013-interactive-terminal-clients.zh.md#生命周期与提交裁定)下原子裁定该输入是启动 Task、引导当前 Task，还是排入后续队列。

客户端缓存的 Session 状态永远落后于服务端。把端点选择下放到客户端，会让闲置、运行与压缩的交界处充满竞态，造成丢消息或两端行为分裂。

### 审批始终保留未发出的草稿

> 无论异步工具审批何时到达正在撰写输入的交互式终端客户端，[审批处理](./PRFC-0013-interactive-terminal-clients.zh.md#审批焦点与草稿保留)仍隔离焦点而不触碰未发出的草稿，并在提示结束后恢复编辑。

终端把文本撰写与审批作答复用在同一条键盘流上。破坏这条契约会导致每次审批门控触发时冲毁正在编写的引导或粘贴内容。

### 呈现仅从既有 AMSP 记录派生

> 无论终端客户端的布局、折叠或检视界面多丰富，[派生呈现](./PRFC-0013-interactive-terminal-clients.zh.md#派生呈现与扩展归属)仍只投影 PRFC-0018 定义的 [AMSP 记录](./PRFC-0018-amsp.zh.md#映射)与 Session 控制事件，绝不为样式新增字段、记录类型或枚举值。

保持 AMSP 封闭可以避免 Trace 存储、Web App 与外部消费方永久背负单一终端渲染器的展示状态。

## Drawbacks
[drawbacks]: #drawbacks

同时维护两种交互形态会使终端渲染与跨平台兼容测试面翻倍（宽字符 CJK、窗口缩放、粘贴与信号处理），轻客户端架构也让本地对话依赖服务端并付出 HTTP/SSE 往返开销。此外，服务端有界运行日志在超长运行中途附着时可能淘汰早期条目，封闭 AMSP 记录把预览与 diff 推导留在客户端，受控视口 TUI 会牺牲部分原生滚屏与拖选习惯，延迟创建也会把部分策略或 Workspace 写入期错误推迟到首条消息才暴露。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **退役 readline 或在本地内嵌 Agent 运行时**：退役 readline 会破坏原生滚屏、管道与 `dumb` 终端场景；内嵌循环会破坏分离保活、多端连续性与 [PRFC-0015](./PRFC-0015-agent-state.zh.md#guide-level-explanation) 热更新。
- **基于外部 Agent API（[PRFC-0018](./PRFC-0018-amsp.zh.md#guide-level-explanation)）构建交互客户端**：Agent API 刻意设定断连即中止、忙时直接拒收而无引导与后续排队，且将 API 会话与人的普通对话隔离。
- **在客户端自行对齐历史与实时流**：`partial_*` 分片不进 Trace，且读历史期间随时可能有新运行启动，客户端启发式去重极易漏行或重复。
- **向 AMSP 加样式字段、在 CLI 加载插件或不定共享契约**：样式元信息会让所有 AMSP 读取方永久买单；运行时加载插件违背 [PRFC-0024](./PRFC-0024-cli-modules.zh.md#cli-从不在运行时加载插件代码)；缺少共享契约则会让 readline 与原生 TUI 逐步分叉。

## Prior art
[prior-art]: #prior-art

- **tmux 与 GNU screen**：将客户端附着与服务端会话寿命解耦，支持分离不中断任务、多端共享实时会话，并在退出时还原终端模式。
- **Pi**：在流式输出期间保持常驻终端编辑器随时可写，并明确区分运行中的 **steer**（回合间注入引导）与 **follow-up**（待当前运行结束后排队执行）。PenguinHarness 沿用了这一编辑器体验与引导/后续区分，同时将提交裁定统一收归服务端单 Session 锁下。
- **交互式编码 Agent TUI（Claude Code、Codex CLI、OpenCode）**：展示了受控视口界面的交互优势（流式输出时持续编辑、可折叠工具输出、行内审批提示），也体现了其与原生滚屏及纯文本工作流之间的取舍，这正是保留 readline 作为对等客户端的原因。
- **LSP 与 Neovim 远程 UI**：把权威后端状态与可替换的前端视图分离，不让渲染概念渗入核心协议。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **跨平台 TUI 验证**：宽字符（CJK 与表情）宽度测量、窗口缩放与备用屏在 macOS、Linux 与 Windows 终端上的表现。
- **窗口化历史分页**：原生 TUI 是先加载近期窗口并按需向上翻页、readline 保持全量渲染，还是两者共用有界尾部加显式展开。
- **更丰富的交互式 A2UI 控件**：两个客户端都以 Markdown / 纯文本回退渲染 `a2ui` 代码块；基于同一语法派生哪些键盘交互控件、体验如何，仍有待敲定。
- **明确非目标**：不为样式扩展 AMSP、不在 CLI 引入运行时插件加载、不改变外部 Agent API 断连即中止的契约（[PRFC-0018](./PRFC-0018-amsp.zh.md#并发与中断)）、不固定快捷键表或配色主题，也不替代一次性 CLI 命令。

## Future possibilities
[future-possibilities]: #future-possibilities

后续可在 readline 与原生 TUI 间共享与界面框架无关的转录投影与工具预览逻辑，基于既有服务端接缝扩展更丰富的检视视图（按 `origin` 投影的子 Agent 分栏、后台任务查看以及支持附件的队列撤回），并引入终端附件暂存或从既有 `a2ui` 代码块派生的键盘交互控件。

---

## Changes

### v1.0.0

- 初始版本。
