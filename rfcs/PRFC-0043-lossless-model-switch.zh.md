# PRFC-0043 会话模型切换

[English](PRFC-0043-lossless-model-switch.md)

- Feature Name: `session-model-switching`
- Start Date: 2026-11-30
- Category: Harness / Agent
- 相关：[PRFC-0018](./PRFC-0018-amsp.zh.md)「AMSP 与 Agent API」、[PRFC-0040](./PRFC-0040-model-thinking-capabilities.zh.md)「模型思考能力」、[PRFC-0045](./PRFC-0045-model-compaction-threshold.zh.md)「会话压缩阈值」

## Summary
[summary]: #summary

本 RFC 完整规定 PenguinHarness 在对话中切换模型的两类入口：**会话内模型切换**与**跨会话模型交接（`/model`）**。

跨会话模型交接（`/model`）原封不动保留普通来源 Session 及其 Trace，在相同 Agent 与 Workspace 下开启延续对话的新 Session（或在组织员工的当前工位会话上更新员工模型并换新工位），其首条提示以指向原会话及其最新 Trace 文件（可用时）的 `[model_switch_from]` 来源块开头。

会话内模型切换（`Session.switchModel`、`POST /api/sessions/:sessionId/switch-model`、CLI `/switch-model` 与 Web App 工具栏模型选择器）保持同一 Session ID、锁定的 Workspace 与连续的 Trace 分片谱系，并按 `mode`（`"auto"`、`"preserve"` 或 `"compact"`，缺省为 `"auto"`）执行尽力而为的切换阶梯。

在所有会话状态下，该阶梯优先选择延迟最低、信息损失最小的路径：尚未完成任何轮次时零模型调用切换；目标客户端接受投影后历史且估算 Token 低于目标[会话压缩阈值](./PRFC-0045-model-compaction-threshold.zh.md#guide-level-explanation)时，在当前分片内保留规范历史（`"preserve"`）并在内存中执行跨供应商线端投影；超出预算时在旧模型上保持前缀不变以生成摘要（`"compact"`）并随下一轮任务惰性轮转分片；旧模型不可达或摘要失败时自动回退至 `[model_switch_from]` 交接。

磁盘上已提交的 [AMSP](./PRFC-0018-amsp.zh.md#reference-level-explanation) 记录逐字节保持不可变，不新增任何 AMSP 记录类型，会话恢复从最新 Trace 分片重建切换后状态（配合可选的旁路来源记录校验原生签名）。

## Motivation
[motivation]: #motivation

### 会话模型切换缺少完整统一的设计规范

用户在 Agent 工作流中切换模型涵盖多类不同场景：

- 先用快速模型读取文件并跑测试，遇到复杂设计问题时切到强推理模型问一轮，再切回快速模型修改代码。

- 将长对话迁移到窗口更小的本地模型，或在换模型的同时主动压缩臃肿的上下文。

- 当前供应商返回 `401`、额度耗尽、服务中断或已从 `.project_config.toml` 移除时，抢救正在进行的 Session。

- 通过 `/model` 在另一模型上另开新对话继续探索，同时原样保留原会话作为对照基准。

此前仓库没有任何 RFC 完整定义会话模型切换：既未界定会话内切换与 `/model` 跨会话交接的职责边界，也未系统规定零轮次上下文、超预算目标窗口、用户中途取消压缩、旧模型不可达与崩溃重启下的降级保证。

### 每次切换强制压缩会抹掉代码细节、增加延迟并击穿前缀缓存

若只要已有完成轮次就把会话内切换一律当作关闭上下文的压缩，切换会把原始工具输出替换成概括性摘要。

精确行号、文件差异与报错堆栈在任务中途丢失，新模型不得不重新读取同一批源码文件。

哪怕 200K 上下文窗口只用了 15K Token，用户也必须先等待旧模型跑完一整轮摘要并支付额外费用。

从模型 A 切到模型 B 问一轮再切回模型 A 时，由于前序轮次已被替换成摘要，模型 A 在切换前建立的提示词前缀缓存随之失效。

### 供应商故障既不能困住会话，也不应白白丢弃装得下的历史

当当前模型的 API 密钥失效、模型被移出配置或压缩中途报错时，若直接拒绝切换，用户的对话进展与 Workspace 状态就会被困在故障模型上。

反过来，只要旧模型无法生成摘要就一律退化为文件路径交接，又会在历史明明装得进目标窗口且根本无需请求故障旧模型的情况下，把已提交轮次从活跃内存中全部丢弃。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 两类模型切换入口

PenguinHarness 提供两类行为明确区分的模型切换方式，分别服务不同工作流：

- **会话内模型切换**（Web App 对话工具栏模型选择器、CLI `/switch-model`、`POST /api/sessions/:sessionId/switch-model` 与 SDK `Session.switchModel`）在同一个 Session 内部更换当前模型。

  Session 保留原有的 `session_id`、锁定的 Workspace、累计 Token 与费用统计、会话绑定的终端与后台进程，以及连续编号的 Trace 分片序列（`<session_id>_001.jsonl`、`_002.jsonl`……）。

- **跨会话模型交接（Web App 中的 `/model`）**在新 Session 中换用另一模型延续对话，普通来源 Session 及其 Trace 保持原样不变。

  选择 `/model` 会先在输入框上方暂存目标模型标记（随草稿持久化，发送前可随时取消；若来源 Session 正在运行任务或执行压缩，交接会等待其回到空闲态以确保 Trace 落盘完整）。

  发送时在来源 Session 所在机器上沿用相同 Agent、Workspace、审批模式与沙盒配置创建新 Session（若在组织员工的当前工位会话上触发，则更新该员工配置的模型并将工位换新到新 Session）。

  首个任务以 `[model_switch_from]` 来源块开头，写明来源 Session ID（以及可用时的会话标题、存在且成功解析时的最新宿主 Trace 文件路径）、Workspace 与原模型组合，随后附上用户输入的正文与附件（输入框为空时发送「换用新模型继续这段对话」）；前序轮次不会注入新的模型上下文，记录了路径时模型在需要背景时按需读取来源 JSONL Trace 文件。

### 会话内切换的核心概念

- **切换模式**：控制会话内模型切换如何处理活跃上下文的策略，取值为 `"auto"`（缺省）、`"preserve"` 或 `"compact"`。

- **无损切换**：即 `"preserve"` 路径，在当前开启的 Trace 分片内追加 `session_update`，在磁盘与引擎内存中完整保留每一轮规范已提交记录，既不调用旧模型也不轮转分片文件，仅在内存中为目标客户端做线端历史适配。

- **压缩切换**：即 `"compact"` 路径，先通过旧模型摘要（或无法生成摘要时的 `[model_switch_from]` 交接）关闭当前上下文，在当前分片末尾追加 `session_update`，并随下一轮任务惰性开启新分片。

- **每轮的来源模型**：由分片开头 `session_meta` 与后续 `session_update` 按顺序确定的每轮已提交请求区间的来源模型身份（`provider`、`model_id` 及其解析后的协议连接与前缀）。

- **线端投影**：向目标模型客户端注入历史前，在不改动磁盘 Trace 记录的前提下适配规范已提交历史与待结转输入的内存转换步骤。

### 会话内切换的尽力而为用户体验阶梯

针对任意 Session 状态，PenguinHarness 按四级阶梯选择满足目标窗口约束且延迟最低、保真度最高的过渡方式，确保用户不会被困在失效的旧模型上：

#### 1. 未运行与零完成轮次切换（零模型调用、零空分片）

- **从未运行过的 Session**：尚未写出任何 Trace 文件时，切换直接在目标模型上重组初始上下文，零模型调用、零 Trace 写入（在托管运行时中仅更新会话元数据记录）；输入框草稿文本与待发送附件原样保留。

- **零完成轮次或刚完成压缩的 Session**：当开启的上下文尚未完成任何一轮对话（含首轮请求失败或被用户中断），或前一次压缩刚关闭分片并持有待发摘要时，不存在需要重新总结的新轮次。

  切换不发任何模型请求、不写多余压缩事件对，直接向当前分片追加 `session_update`，将新分片的创建推迟到下一条用户消息到来时执行（因此连续切换 `A -> B -> C` 或切换后不再发消息绝不会留下空分片文件），并把既有摘要与未获回应的输入结转下去。

#### 2. 预算内同分片无损切换（`"preserve"`，`"auto"` 下自动默认选用）

当开启分片存在已提交轮次或待结转输入时，`"auto"` 与 `"preserve"` **在触碰旧模型之前**先校验目标模型、检查目标客户端能否接受投影后的历史，并将估算上下文 Token 与目标模型的[会话压缩阈值](./PRFC-0045-model-compaction-threshold.zh.md#guide-level-explanation)对比：

- 当目标客户端接受投影后的历史且估算 Token 低于目标预算时，Session 在当前开启的 Trace 分片内追加 `session_update`，不轮转文件也不改写前序记录，在内存中投影异源推理、签名、工具调用 ID 与不受支持的媒体，更新 `# Environment` 中的模型身份，并同步目标模型的思考设置（[PRFC-0040](./PRFC-0040-model-thinking-capabilities.zh.md#guide-level-explanation)）。

- 由于全程不调用旧模型，即便旧模型返回 `401`、断网下线或已从 `.project_config.toml` 移除，Session 也能以零旧模型请求、零规范历史损失直接切到可用模型。

- 若调用方显式指定 `mode: "preserve"`，而估算 Token 达到或超过目标预算或目标客户端无法接受投影后的历史，切换在改动任何会话状态前前置拒绝（`context_exceeds_target` 或 `unsupported_preserve`），绝不在背地里静默压缩。

#### 3. 超预算旧模型摘要切换（`"compact"`，`"auto"` 超预算时自动回退）

当估算 Token 达到或超过目标预算，或 `"auto"` 下目标客户端不支持注入投影历史，或调用方显式传入 `mode: "compact"` 时：

- 在摘要启用且旧模型可达的前提下，Session 在**旧模型**上执行上下文压缩——即便 Agent 配置的 `compaction.mode` 为 `"discard"` 也始终采用 `summarize` 模式（唯一例外是按长度压缩已关闭且 `compaction.mode` 为 `"discard"` 时的 `"auto"` 回退，此时跳过摘要直接走交接）——使用保持旧模型、系统提示词、工具定义与当前思考档位不变的普通压缩轮次，使旧供应商的提示词前缀保持缓存复用资格。

- Session 的模型元数据与 `session_update` 推迟到摘要与目标上下文组装都成功后才提交：**一旦用户在等待摘要期间停止压缩（或目标上下文打开失败），系统不写 `session_update` 也不轮转分片，Session 留在原模型上**（用户停止前已完成的压缩工具轮次仍留在该旧上下文历史中）。

- 摘要与目标上下文开启完成后，指向目标模型的 `session_update` 追加到关闭分片末尾；下一轮任务到来时才惰性开启目标模型的新分片，依次写入目标 `session_meta`、MCP 连接事件对（如有）、`tool_list_ready`、`[context_summary]` 摘要块与用户消息。

#### 4. 旧模型不可达或摘要失败兜底（`[model_switch_from]` 交接）

当需要执行 `"compact"` 切换但无法获得摘要时——无论是旧模型已不可用（已移出 `.project_config.toml` 或缺失凭据，此时绝不向旧模型发任何请求）、未启用摘要，还是摘要请求以非用户停止的任何错误告终（服务商宕机、网络超时、重试耗尽后仍被限流、凭据被拒或上下文超出旧模型窗口）：

- 只要目标上下文能够正常开启，PenguinHarness 就绝不把 Session 困在故障旧模型上，而是在旧分片写入带错误原因的 `summarize` 压缩闭合事件对与 `session_update`，并在新上下文原本放摘要的位置放入一条 `[model_switch_from]` 交接块，写明当前 Session ID、Workspace、原模型组合以及（挂载了 Trace 文件时）刚关闭 Trace 分片的绝对路径，供目标模型按需读取 JSONL Trace，同时把未发出的用户纯文本结转过去。

- 即便某个 Session 的模型是在服务器停机期间被删除或失去凭据的，服务器也能专门为执行切换而恢复或重建该 Session，并严格遵循调用方请求的 `mode`。

### Web App 与 CLI 交互体验

在 Web App 工具栏模型选择器中：

- 在零轮次会话、刚完成压缩的会话，或估算 Token 低于目标预算的会话中选择目标模型时，直接发送 `mode: "preserve"` 立即切换而不弹压缩确认框；若并发上下文增长或目标客户端限制返回 `409 context_exceeds_target` 或 `409 unsupported_preserve`，选择器再提示用户确认后再执行 `"compact"`。

- 当已有已提交轮次且满足 `"preserve"` 条件时，选择器同时提供显式的次要操作以主动先压缩再切换（`mode: "compact"`）。

- 确认框仅在实际会在可达旧模型上运行 `"compact"` 时才提示压缩警告（停止正在运行的摘要会保留原模型）；当旧模型已不可用且需走 `"compact"` 时，确认框平实说明不会生成摘要、目标模型将改为接收 Trace 交接信息。

在 `penguin chat` 中，`/switch-model <provider> <model_id>` 缺省为 `"auto"`，并支持互斥的 `--preserve` 与 `--compact`。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 切换入口边界、目标校验与拒绝契约

会话内切换（`Session.switchModel`）在空闲任务边界运行（或通过服务端 `whenIdle: true` 排在运行中任务之后），全程保持 `session_id` 与 `workspace` 不变。

跨会话交接（`/model`）在来源 Session 所在机器上沿用相同 Agent、`workspace`、审批模式与沙盒配置新建独立 Session（或在组织员工的当前工位会话上更新员工模型并换新工位会话），将 `[model_switch_from]` 块作为初始任务输入的首个分片，后跟用户正文与附件（若来源 Session 无 Trace 文件或路径查询失败则省略路径行）；重放通过块内 `session_id` 区分二者：`/model` 指向另一个来源 `session_id`，而会话内切换兜底生成的 `[model_switch_from]` 位于新分片开场摘要槽位且写的是当前分片自身的 `session_id`。

在触碰旧模型、写入 Trace 或改动内存状态之前，`switchModel` 先完成参数与目标校验：

1. 非滞留 Session 切往当前已生效的同一 `(provider, model_id)` 时，按幂等空操作直接返回 `"completed"`。

2. 非法 `mode` 取值直接校验失败（服务端返回 `HTTP 400`）。

3. 目标 `(provider, model_id)` 必须存在于 `.project_config.toml` 且能构造出客户端：未配置条目抛出 `ModelSwitchRefusedError("model_not_configured")`，缺失凭据或当前会话不支持切换抛出 `ModelSwitchRefusedError("model_unavailable")`。

   SDK 创建会话时显式传入的凭据覆盖项（`apiKey` 或 `baseUrl`）仅绑定于创建时的初始模型条目；切往任何其他模型一律解析目标条目自身配置的凭据，防止把一家供应商的密钥发往另一家。

4. 在持有已提交历史或待结转输入的开启上下文上，显式指定 `mode: "preserve"` 时，若目标客户端不支持注入历史或其序列化器拒绝投影载荷则抛出 `ModelSwitchRefusedError("unsupported_preserve")`，若估算目标 Token 达到或超过目标预算则抛出 `ModelSwitchRefusedError("context_exceeds_target")`（尚未运行与刚闭合分片的零轮次上下文通过下一轮请求直接携带待发输入，不调用历史注入接口，仅检查目标预算）。

### 目标上下文预算与模式判定

在持有已提交历史或待结转输入的开启分片上，`"auto"` 与 `"preserve"` 先验证目标客户端的历史注入与投影载荷合法性（即便没有有限 Token 上限也必须满足：不支持注入或投影校验被拒时，`"preserve"` 以 `unsupported_preserve` 拒绝，`"auto"` 回退至 `"compact"`），随后再将估算 Token 与目标预算比较：

- 按长度压缩开启时，预算等于按 [PRFC-0045](./PRFC-0045-model-compaction-threshold.zh.md#reference-level-explanation) 为目标模型解析出的有效压缩阈值（含窗口预留与阶梯计费分档线预留的目标自动阈值，或上限为目标窗口减去窗口预留量的 Agent 手动 `max_context_length`），与切换后轮次检查点读取的数值一致。

- 按长度压缩关闭（`max_context_length <= 0`）且目标模型声明了可用上下文窗口时，上限取目标窗口减去输出安全余量与最小输出 Token 下限。

  达到或超过该上限时，`"preserve"` 以 `context_exceeds_target` 拒绝，而 `"auto"` 回退至 `"compact"`（当压缩已配置、`compaction.mode` 不为 `"discard"` 且旧模型可达时执行摘要压缩；否则不调用旧模型，直接走 `[model_switch_from]` 交接）。

  若按长度压缩已关闭且目标未声明可用上下文窗口，则不设有限 Token 上限，通过历史注入校验的目标均选用 `"preserve"`。

- 估算的目标上下文 Token 取最近一次上报的请求总 Token 数（为正数时参与比较；读数为零时仅采用启发式估算）与目标系统提示词、序列化工具定义、投影后的已提交历史、持有的开场摘要及投影后的待结转消息近似 Token 之和中的较大者——既避免中间轮次折叠了媒体或推理后切回原模型时低估体积，也在零已提交轮次但存在待发送输入时准确计入预算。

### 未运行与零完成轮次的状态过渡

1. **从未运行过的 Session（尚未写出 Trace 分片）**：`switchModel` 在目标模型上重组初始上下文，不向 Trace 写入任何记录。

   在 `"auto"` 与 `"preserve"` 下，任何预先排入的待结转输入都会向目标做线端投影并检查目标预算（估算 Token 达到或超过预算时，`"preserve"` 以 `context_exceeds_target` 拒绝，`"auto"` 将待结转输入过滤为纯文本）；在 `"compact"` 下待结转输入直接过滤为纯文本。

2. **刚完成压缩的上下文（零完成轮次，惰性分片轮转已挂起）**：前一次压缩已在当前分片写下 `compaction_end`，持有开场摘要（`summarize` 模式下）并推迟创建下一分片文件。

   此时切换发出零次模型请求且不写第二对压缩事件，在目标模型上准备下一段上下文并检查开场摘要加投影后待结转输入的目标预算：估算 Token 严格低于预算时，`"auto"` 与 `"preserve"` 保留投影后的待结转输入（含切往视觉模型时的待发图片）；估算 Token 达到或超过预算时，`"preserve"` 抛出 `context_exceeds_target`，而 `"auto"` 保留开场摘要并将其余待结转输入过滤为纯文本。

   `switchModel` 保持惰性分片轮转与开场摘要挂起状态，并向已闭合分片追加点名目标模型的 `session_update`，因此提问前连续切换（`A -> B -> C`）或闲置切换绝不生成空分片文件。

3. **开启分片但零完成轮次（首轮请求被中断或失败）**：因已完成轮次数为零，没有任何已提交回复可供总结，故发出零次模型请求且不写压缩事件对。

   走 `"preserve"`（或 `"auto"` 下目标支持注入历史且待结转输入低于目标预算）时，`switchModel` 向当前开启分片追加 `session_update`（工具 Schema 变化时一并写入 `tool_list_ready`），将投影后的待结转输入（含开场摘要与待发用户输入）留在同一开启分片内继续运行。

   走 `"compact"`（或回退路径）时，`switchModel` 不写压缩事件对即替换当前上下文，向当前分片追加 `session_update` 并在内存中挂起惰性分片轮转，进程不中断时下一条消息会将原开场 `[context_summary]` 或 `[model_switch_from]` 重写到新分片头部，并在内存中结转未获回应的用户纯文本而不将其重复写入新分片（若在完成任何轮次前进程重启，重放则在现有零轮次分片内直接在目标模型上恢复开场块与未获回应的输入）。

### 同分片无损切换、线端投影与思考设置解析

为执行模型切换加载 Session 时，即便会话标有滞留状态，Trace 恢复仍从磁盘载入完整的已提交历史。

当开启分片持有已提交轮次或待结转输入且 `mode` 为 `"preserve"` 或 `"auto"` 时，`switchModel` 在触碰旧模型前先预备目标上下文：

1. **前置目标检查且零旧模型调用**：一旦判定命中 `"preserve"`，`switchModel` 跳过旧模型校验且绝不请求旧模型，使凭据失效（`401`）、断网或已移出配置的滞留会话无损保住全部规范历史轮次。

2. **规范历史与来源区间跟踪**：内存态执行与 Trace 重放一并维护规范已提交 `model_msg` 列表及按 `session_meta` 与分片内 `session_update` 索引的来源区间表（记录 `provider`、`model_id`、解析后的协议连接、系统提示词与序列化工具集），并在磁盘旁维护轻量的每会话旁路来源记录以供恢复时核验连接与工具集。

   规范历史仅在关闭上下文的压缩发生时清空，因此多跳往返切换（`A -> B -> A`）始终从完整的规范轮次重新投影，而非从裁剪过的中间视图二次转换。

3. **受控更新 `# Environment` 模型身份**：上下文组装保留当前开启分片冻结的系统提示词快照（`AGENTS.md`、Memory、Skills 与 `{{DATE}}`），仅同步更新 `# Environment` 下的 `Provider` 与 `Model ID` 两行，既让模型 B 获得准确运行身份，又能在切回模型 A 时逐字节还原模型 A 最初的系统提示词前缀。

4. **厂商中立的跨供应商线端投影**：只有 `model_msg` 记录会进入 LLM 客户端历史边界（`session_meta` 与 `session_update` 从不进入），且线端投影与切换编排不含任何硬编码模型名或厂商名。注入目标客户端前，线端投影对规范已提交历史与待结转输入构建只读视图：

   - **来源与目标一致且已记录前缀兼容**：当轮次来源 `(provider, model_id)` 及已核验的协议连接与目标一致，且系统提示词与序列化工具集均未出现已知偏离（在来源与目标各自记录了对应值时逐项比对）时，原生 `thinking`、`inline_thinking` 与 `fidelity` 原样透传；当连接未经核验或已记录的提示词、工具集前缀发生偏离时，干净剥离不透明签名与推理项。

   - **异源区间**：省略异源 `thinking` 与 `inline_thinking` 记录（同时按尝试来源结构化剥离异源中断块 `[turn_aborted]` / `[turn_retried]` 内的半截未提交推理，完整保留用户文本）；保留已提交 `text`、`tool_call` 与受支持 `inline_data` 的正文并剥离异源 `fidelity`；若省略后整轮 assistant 消息不再剩余任何可序列化项，则合成一条最小非空占位 assistant `text`，保证角色交替与工具语法合法。

   - **确定性 `tool_call_id` 单射归一化**：已提交历史与待结转输入中的每一对 `tool_call` 与 `tool_call_output` 共用同一张确定性、无碰撞的单射映射表：在按 ID 配对的目标上，同源轮次剥离 `#n` 消歧后缀并保留未冲突的非空原生 ID（碰撞时重映射），异源轮次额外把不符合可移植 `[a-zA-Z0-9_-]{1,64}` 语法的 ID 归一化为互异的合法标识符——同时预留原始与映射后的 ID 以防后续轮次碰撞——在按名称配对的目标上则还原函数名配对，磁盘 Trace 上的原始 ID 逐字节不变。

   - **视觉图片与历史内联媒体独立判定**：图片能力（`image_url` 与 `tool_call_output.images`）和历史 `inline_data` 能力分别按目标模型与协议客户端独立检查：支持视觉但不支持历史 `inline_data` 的目标照常原样接收 `image_url` 与 `tool_call_output.images`，仅将 `inline_data` 折叠为确定性纯文本说明；不支持视觉的目标则在内存中把 `image_url` 与 `tool_call_output.images` 折叠为纯文本说明（若 `tool_call_output.output` 原本为空则补入说明文本），保留映射后的 `tool_call_id` 并让磁盘 Trace 媒体原样留存供日后切回使用。

5. **先持久化落盘、后切换内存态**：在内存中完成目标客户端投影注入与校验后，`switchModel` 先按流顺序向当前活跃 Trace 分片写入 `session_meta`（若尚未写入）、目标连接记录、工具变化时的 `tool_list_ready` 以及 `session_update`，落盘成功后再原子切换活跃 LLM 客户端、环境绑定、Session 模型元数据与目标思考配置（[PRFC-0040](./PRFC-0040-model-thinking-capabilities.zh.md#reference-level-explanation)），并保持轮次计数不变。

### 压缩切换、旧模型摘要与 Trace 路径交接

当已有完成轮次的上下文指定 `mode: "compact"` 或由 `"auto"` 回退至 `"compact"` 时：

1. **旧模型可达性检查**：`switchModel` 先校验旧模型在当前配置与凭据下是否仍可构造。

2. **保持前缀一致的旧模型摘要**：旧模型可达且摘要启用时，引擎在当前活跃的旧模型客户端上发起一次强制为 `summarize` 模式的普通 `manual` 压缩（即便 Agent 的 `compaction.mode` 设为 `"discard"` 也强制生成摘要）。

   由于该请求沿用旧模型、原系统提示词、原工具定义与当前思考档位，仅在末尾追加一条压缩提示用户消息，它使旧供应商的提示词前缀保持缓存复用资格且不混入任何目标模型信息，压缩产生的 Token 计入旧模型账下。

3. **推迟状态变更、取消边界与目标开启失败**：上下文启动初始化或旧模型摘要等待完成期间，Session 的模型元数据与 Trace 模型状态均保持在旧模型上。

   一旦 `signal` 在启动初始化或旧模型摘要等待期间中止，压缩立即停止且不轮转分片、不写 `session_update`，Session 留在原模型上（停止前已完成的压缩工具轮次及其待处理工具结果照常留在该旧上下文历史中；相对地，不可达旧模型的交接不发远端请求，一旦启动即同步完成内存轮转）；同理，若打开目标上下文失败（`fatal`），切换以 `fatal` 在旧模型上终止且不写 `session_update`。

4. **旧模型不可达或摘要失败（`[model_switch_from]` 兜底交接）**：

   - 当旧模型未通过校验（`model_not_configured` 或 `model_unavailable`），或未配置压缩（含 `"auto"` 在 `max_context_length <= 0` 且 `mode: "discard"` 下回退）时，旧模型收到零次请求；目标上下文成功打开后，引擎写入标有 `error_code: "unavailable"` 的闭合 `manual` `summarize` 压缩事件对，并以 `[model_switch_from]` 作为新上下文开场消息完成内存轮转。

   - 当已发出的旧模型摘要请求以非用户停止的任何错误结束（服务商不可用、网络或超时错误、重试耗尽仍限流、密钥被拒或上下文溢出）且目标上下文成功打开时，闭合 `summarize` `compaction_end` 记录对应错误码，并在交接兜底档采用该 `[model_switch_from]` 块。

   - `[model_switch_from]` 块写明本 Session 的 `session_id`、Workspace、原 `(provider, model_id)` 组合以及（Session 挂载了 Trace 文件时）刚关闭 Trace 分片在宿主上的绝对路径，引导目标模型按需读取该 JSONL Trace 及更早分片；待结转输入过滤为剥离了半截未提交推理的用户纯文本。

5. **闭合 `session_update` 与惰性开启新分片**：摘要或交接在内存中接管已打开的目标上下文后，`switchModel` 通过 Session 的尽力而为记录写入器向刚闭合的分片末尾追加点名目标 `(provider, model_id)` 的 `session_update`（采用交接块开启新上下文时，紧跟 `session_update` 向流输出 `[model_switch_from]`），同步目标上下文的思考设置（[PRFC-0040](./PRFC-0040-model-thinking-capabilities.zh.md#reference-level-explanation)），此时不开新分片文件。

   下一轮任务启动时，其 `task_begin` 追加在旧分片的 `session_update` 之后；新上下文首次落盘时才惰性开启新分片，头部依次写入目标 `session_meta`、连接事件对（如有）、`tool_list_ready`、`[context_summary]`（或 `[model_switch_from]`）以及用户输入。

### 零新增 AMSP 记录类型与崩溃恢复重放

持久化 Trace 文件与 `/api/amsp/v1` 事件流不新增任何 [AMSP](./PRFC-0018-amsp.zh.md#reference-level-explanation) 记录类型或 `model_msg` 字段。

`resumeSession` 从索引最大的 Trace 分片重建会话状态（存在可选旁路来源记录时用于签名校验与现代分片识别，缺失时安全回退为保守剥离签名）：

1. **`session_update` 写入前崩溃**：

   - 若进程在压缩运行中途退出（仅有 `compaction_begin` 而无 `compaction_end`），恢复流程在写入新记录前先补齐一条状态为 `retryable` 的 `compaction_end` 闭合悬空区间，并在**旧模型**上恢复已提交上下文。

   - 若旧模型压缩已写下完成的 `compaction_end`（`summarize`），但进程在追加 `session_update` 前退出，丢失的只是这次模型切换：Session 恢复在**旧模型**上，`compaction_end` 无错完成时将 `[context_summary]` 挂为待发摘要，`compaction_end` 记录了错误时则将重建的压缩交接说明挂为待发开场说明。

2. **`session_update` 写入后、下一条 `request_begin` 之前崩溃**：

   - **前序带有闭合 `compaction_end`**：当前分片上下文视为已闭合，下一段上下文开在最后一条 `session_update` 指定的目标模型上（连续多次切换时取最后一条）。

     `compaction_end` 无错完成时重建 `[context_summary]`；`compaction_end` 带 `error_code: "unavailable"` 且后跟 `session_update` 时重建点名紧邻压缩前旧模型的 `[model_switch_from]` 块并保留切换前后的用户纯文本；旧模型摘要尝试因远端错误（`"auth"`、`"rate_limited"` 等）结束后跟 `session_update` 时，从该分片重建可配置的压缩交接说明（按交接模板折叠压缩前背景，并原样携带 `compaction_end` 之后记录的用户输入）；显式 `mode: "discard"` 压缩后则不带开场摘要开启上下文（保留 `compaction_end` 之后记录的用户输入）。

   - **前序无闭合 `compaction_end`（无损切换或零轮次切换）**：重放保持当前分片开启，按顺序推进所有 `session_update` 直至最终目标模型，带来源区间投影规范已提交历史，并还原开场所带的 `[context_summary]` 或会话内 `[model_switch_from]` 块、未获回应的用户输入及配对补齐占位项。

     一旦轮转后的新分片已在磁盘开出并在 `session_meta` 后写下开场摘要，首轮请求完成前再次切换或重启仍能识别该开场摘要并结转下去而不会重复写入（若进程恰好在写出新分片 `session_meta` 之后、追加开场摘要之前的极窄窗口异常退出，恢复会在目标模型上开启该新分片，不回溯前序分片重建摘要）。

3. **开启分片在切换后已运行后续请求时崩溃**：重放顺序跟踪 `session_meta` 与每条分片内 `session_update`，将每个已提交的 `request_begin` 至 `request_end("completed")` 区间归属到当时的来源模型，丢弃末尾未提交请求但回收其非压缩用户输入与配对补齐项，并在最新 `session_update` 模型上恢复。

4. **PRFC-0043 之前的存量分片与下游 Trace 读取器**：磁盘上既无旁路来源记录也不含早先分片内切换后请求的存量分片，若在已提交轮次末尾遗留未伴随压缩的裸 `session_update`，在投影轮次低于目标可用窗口上限时原地无损重放，达到或超出上限时回退为 `[model_switch_from]` 闭合。

   上下文构成统计、Trace 分页、逐次调用计费与会话分叉读取器同样沿分片时间线跟踪 `session_meta` 与 `session_update`，并在历史模型已移出配置时平顺降级。

### HTTP 接口、服务端运行时与停机滞留恢复

- **SDK 与 HTTP 响应契约**：直接调用 SDK 的程序在推进 `Session.switchModel` 时收到 `ModelSwitchRefusedError`。在 `POST /api/sessions/:sessionId/switch-model`（`{ provider, modelId, mode?: "auto" | "preserve" | "compact", whenIdle?: boolean }`，`mode` 缺省为 `"auto"`）上，同步 `ModelSwitchRefusedError`（`model_not_configured`、`model_unavailable`、`context_exceeds_target`、`unsupported_preserve`）与同步 `"preserve"` 中止（`switch_aborted`）返回 HTTP `409`，不会让会话状态闪烁为 `"compacting"`。

- **同步 `200` 与流式或排队 `202`**：零轮次切换、`"preserve"` 切换、同模型空操作，以及到达时会话本就空闲并同步完成的 `whenIdle: true` 请求返回携带 `{ session }` 的 HTTP `200`，不发布 `"compacting"` 状态。

  进入流式路径的压缩切换（含 `"auto"` 或 `"compact"` 下进入压缩前的中止，后者流式发出中止事件并回到 `"idle"`）以及排在繁忙会话后的 `whenIdle: true` 请求返回携带 `{ sessionId }` 的 HTTP `202`（排队时额外附带 `queued: true`）。

- **停机期间滞留会话的恢复**：若冷态 Session 持久化的当前模型在服务停机期间被移出配置或失去凭据（常规加载会拒绝），服务端专门为本次切换加载或重建该会话：无 Trace 文件的冷态会话直接在目标模型上重建（返回携带 `{ session }` 的 `HTTP 200`），带有 Trace 的会话则遵循 `mode`（`"preserve"` 在预算内保留规范历史、超预算则以 `409` 拒绝；`"compact"` 走 `[model_switch_from]` 交接；`"auto"` 在满足条件时走 `"preserve"`，否则走 `[model_switch_from]` 交接），迁出后清除滞留状态；若切换被拒绝、中止或失败而未迁出，则立即驱逐该临时滞留运行时。

- **`whenIdle` 排队位置与延迟预算检查**：当 `whenIdle: true` 排在运行中任务之后时，服务端先前置校验 `mode` 与目标模型；首次排入的切换排在当时已排队的追问之后，若在该切换执行前收到新的 `whenIdle: true` 切换，则在原排队位置上原地更新目标模型与 `mode`（因此在首次切换与替换切换之间提交的追问将在替换后的新模型上运行）。

  待排队轮到该切换且会话处于空闲态时，服务端再评估上下文预算；若排队的 `"preserve"` 届时达到或超出目标预算（或未通过历史注入校验），切换直接取消而不压缩，向会话通道发布延迟拒绝通知，并将 Session 留在原模型上。

## Invariants
[invariants]: #invariants

### 切换失败与取消绝不困住或破坏会话

> 无论旧模型发生何种故障或用户在等待期间取消[压缩切换](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)，[会话内模型切换](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)要么在轮转提交前将 Session 留在原模型上，要么完整切换到已开启的目标上下文并保留可恢复的历史。

目标校验拒绝、目标上下文组装失败，以及在启动初始化或旧模型摘要等待完成期间收到的用户取消，绝不会写出模型更新事件或轮转分片，Session 继续留在原模型上。

反过来，一旦目标上下文顺利开启并进入轮转，旧模型不可达或摘要失败绝不会把 Session 困在旧模型上：[无损切换](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)直接保留规范轮次，[压缩切换](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)则将会话与 Trace 上下文交接到目标模型。

打破任一侧，都会导致内存会话状态与上下文边界脱节，或让供应商过期与宕机把用户锁死在无法继续对话的会话里。

### 模型切换不改动既有记录

> 无论发生多少次[会话内模型切换](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)或[跨会话模型交接](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)，磁盘上此前已写入的每一轮 [AMSP](./PRFC-0018-amsp.zh.md#reference-level-explanation) 记录都逐字节保持原样。

跨会话模型交接不触碰普通来源 Session 及其 Trace，压缩切换原地闭合旧分片并惰性开启新分片，[无损切换](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)则严格只在内存中的[线端投影](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)阶段适配历史格式。

分片开头元数据与模型更新事件按顺序界定[每轮的来源模型](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)，工具输出、工具调用标识符、媒体载荷与供应商签名在磁盘上一律原样留存。

一旦模型切换改写或裁剪已落盘的 Trace 行，审计可追溯性就会受损，日后切回原模型时也无法找回原生签名与内嵌媒体。

### 恢复重放与实时上下文在无损切换上等价

> 无论 Session 在内存中继续运行还是重启后从 Trace 恢复，已持久化记录的[无损切换](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)都会得到相同的当前模型、规范已提交历史与[每轮的来源模型](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)。

在开启分片上，已持久化落盘且未伴随闭合压缩的模型更新事件在原分片内原地推进当前模型而不关闭分片，已完成的压缩区间则闭合该分片以供下一上下文开启。

内存态执行与 Trace 恢复重放在单次无损切换、下一条提问前的连续切换以及切换后继续对话的场景下，对规范已提交轮次遵循同一套来源区间跟踪规则。

缺少这一等价性，无损切换后一旦重启服务，恢复流程就会退回分片头部模型，或静默丢弃内存会话原本保有的已提交轮次。

### 异源模型签名不跨模型边界发送

> 每当[线端投影](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)为目标模型准备历史时，[每轮的来源模型](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)或已记录前缀兼容条件与目标不匹配的不透明保真数据与推理记录绝不原样发往目标供应商。

密码学思维签名、二进制或加密推理载荷与供应商阶段标记仅对生成它们的模型连接与前缀条件有效。

线端投影省略异源推理记录、剥离异源或前缀已偏离的保真元数据，并在已提交历史与待结转输入间单射归一化发生碰撞或异源不兼容的工具调用标识符，同时保持 assistant 正文与一对一工具调用配对合法。

跨模型边界转发异源签名或发生碰撞的调用标识符，会触发确定性的序列化失败或上游接口拒绝。

## Drawbacks
[drawbacks]: #drawbacks

单个开启的 Trace 分片在经历无损切换后可能包含多个模型生成的轮次，因此分片读取逻辑（恢复、分页、费用拆解与会话分叉）必须沿分片跟踪 `session_update` 记录，不能只读一次开头的 `session_meta`。

从模型 A 无损切往模型 B 的首轮请求在模型 B 侧通常是一次冷缓存写入（除非模型 B 恰好保有匹配的前缀缓存）；切回模型 A 后，也只能在工具、思考设置与供应商缓存留存允许时复用到模型 B 发言前的那段前缀。

切换前的预算判定依赖已上报用量与字符及媒体启发式估算，而非目标专属分词器，常规场景下由压缩预留量吸收分词误差。

轮转分片的切换（`"compact"`）在跨分片重放边界上存在有界的尽力而为取舍：跨轮转在内存中结转的未获回应用户纯文本保留在已闭合的旧分片上，不会重复写入新分片；远端旧模型摘要失败后若在下一条提问开出新分片前重启，重放会从旧分片重建可配置的压缩交接说明，而非内存中的 `[model_switch_from]` 块与切换前纯文本结转；闭合 `session_update` 的尽力而为落盘失败，或在写出新分片 `session_meta` 与开场摘要之间的极窄窗口异常退出，也会使磁盘尾部落后于内存迁移。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

### 保留会话内切换与 `/model` 跨会话交接两套独立入口

若把 `/model` 与会话内切换合并成单一入口，用户要么每次分支尝试新模型都不得不改动原对话，要么在日常中途换模型时丢失当前 Session ID、运行中的终端与内存上下文。

保留 `/model` 跨会话交接可将普通来源会话定格为干净的对照检查点，而 `Session.switchModel` 则在原会话内按尽力而为阶梯推进对话。

### 在 `"compact"` 中用旧模型而非目标模型生成摘要

当历史已超出目标模型预算（或用户主动要求压缩）时，若直接把超长原始历史发给目标模型做摘要，不仅可能当场超出目标上下文窗口，还会在目标侧承担整段无缓存提示词读取成本。

在旧模型上生成摘要可使其提示词前缀在原有窗口内保持缓存复用资格，而旧模型不可达或摘要失败的场景则由 `[model_switch_from]` 路径交接完整兜底。

### 采用三种显式模式并以 `"auto"` 为缺省值

缺省采用 `"auto"` 在预算允许时省去了多余的摘要延迟、Token 开销与代码细节损失，超预算时又通过旧模型压缩保护小窗口目标模型不溢出。

保留 `"compact"` 让用户可在长对话臃肿时主动整理上下文；显式选择 `"preserve"` 时，一旦无法保留历史即直接拒绝（SDK 抛出 `ModelSwitchRefusedError`，服务端返回 HTTP `409`），避免触发未经确认的压缩。

### 省略异源推理记录，而非包裹 `<thinking>` 标签混入可见正文

把异源 `thinking` 文本包进 `<thinking>…</thinking>` 标签转成普通 assistant `text`，会诱导目标模型在面向用户的回复中模仿输出字面 `<thinking>` 标签，白占上下文预算，还会与将 `<think>`、`</think>` 视为特殊控制词元的模型家族冲突。

直接省略异源 `thinking` 与 `inline_thinking` 记录，仅在整轮 assistant 消息不再剩余任何可序列化项时填入最小占位文本，既避免提示词污染，也保持角色交替合法。

### `"preserve"` 留在当前分片，`"compact"` 惰性轮转分片

若在 `"preserve"` 上轮转分片，要么会在磁盘上重复复制前序记录，要么会打破单个开启分片承载完整活跃上下文的规则；而若在 `"compact"` 切换完成瞬间提前创建新分片文件，连续切换或切换后闲置就会在磁盘上留下一串空分片。

让 `"preserve"` 留在当前开启分片内，并让 `"compact"` 的新分片随下一轮任务惰性开启，同时消除了重复记录与空分片文件。

### 复用 `session_update`，而非新增 AMSP 记录类型

新增专用切换事件或在每条 `model_msg` 上附加模型字段，都会不必要地扩张默认封闭的 AMSP 记录词汇表。

关闭上下文的切换在 `session_update` 前写入已完成的 `compaction_end`，而无损切换与零轮次切换只写不伴随闭合压缩的 `session_update`，既有记录类型已足以无歧义表达全部状态。

## Prior art
[prior-art]: #prior-art

`pi-mono` 在统一消息列表上支持跨 Anthropic、OpenAI 与 Gemini 的会话内模型切换，仅在同模型匹配时保留原生思维签名，跨模型时剥离不兼容推理并保持工具调用配对完整。

Codex CLI 与 OpenCode 在活跃历史上原地切模型，同时保留手动 `/compact` 命令与临近窗口上限时的自动压缩；Aider 的 Architect/Editor 双模型工作流同样让推理模型与编辑模型共享原始源码上下文而非有损摘要。

MMSP 将可移植的 `UniMessage` 项与不透明 `fidelity` 映射分离，在 LLM 客户端层提供了清晰的线端投影边界。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **同供应商同系列模型的签名兼容**：为保证引擎不含厂商规则，线端投影按 `(provider, model_id)` 与连接精确一致判定。

  后续是否由 MMSP 在适配器层暴露同系列快照的签名兼容判断，可独立演进且无需修改 Trace 格式。

## Future possibilities
[future-possibilities]: #future-possibilities

- **单轮临时问诊第二模型**：工作流可基于分片内完整上下文向第二模型提问一轮，随后自动切回主模型。

---

## Changes

### v1.0.0

- 初始规范：定义涵盖会话内模型切换（`auto`、`preserve`、`compact`）、跨会话 `/model` 交接、跨供应商线端投影、不可达模型兜底恢复与 Trace 崩溃重放的会话模型切换机制。
