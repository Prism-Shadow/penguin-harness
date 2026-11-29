# PRFC-0040 模型思考能力

[English](PRFC-0040-model-thinking-capabilities.md)

- Feature Name: `model-thinking-capabilities`
- Start Date: 2026-11-30
- PRFC PR: none yet (native to this repository)
- Design Issue: [Prism-Shadow/penguin-harness#1959](https://github.com/Prism-Shadow/penguin-harness/issues/1959)
- Implementation PR: —（本 RFC 落地后由它自己的实现 PR 承载）

## Summary
[summary]: #summary

本 RFC 按模型与协议能力绑定可选思考档位，不再全局展示固定的五档。

内置目录与 Project 模型表声明模型接受的档位。

支持关闭思考的模型可显式开放 `"none"`。

自定义模型省略该配置时，由 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 协议路由提供安全默认值。

[`packages/core`](https://github.com/Prism-Shadow/penguin-harness/tree/main/packages/core) 保持厂商中立。

AMSP 事件流与 Trace 记录不新增任何类型或字段。

## Motivation
[motivation]: #motivation

### 固定五档列表在不同网关与模型上频繁失效

目前 Web 端与 CLI 对所有模型统一展示五个档位：`low`、`medium`、`high`、`xhigh` 与 `max`。

参见 [`thinking-level.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/model-picker/thinking-level.ts) 与 [`thinking-command.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/cli/src/thinking-command.ts)。

[`catalog.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model-catalog/catalog.ts) 与 [`project-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/project-config.ts) 均未记录模型推理能力。

日常使用中，这会带来四个问题：

第一，`openai-chat` 网关照常显示全部五档。

除 Mistral 外，[MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 在 Chat Completions 上会忽略 `thinking_level`。

切换菜单不会发出任何参数，却仍弹窗提示先执行 `/compact`。

第二，OpenRouter 与 ModelScope 等 `openai-responses` 网关不会自动降级档位。

它们会把 `reasoning.effort` 原样转发给上游。

仅支持前三档的模型收到 `xhigh` 或 `max` 会返回 HTTP 400。

不支持推理的模型收到任意 `reasoning.effort` 也会返回 HTTP 400。

第三，界面与 `/thinking` 隐藏了 `"none"`。

[`runtime-form.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/agents/runtime-form.ts) 也不支持清空已保存档位。

Claude、Gemini Flash、GPT-5、GPT-6、Qwen3 与 GLM 都支持关闭思考。

在 `openai-chat-vllm-adapter` 默认 Qwen3 模板下，只有 `"none"` 能关闭思考。

第四，在 [`draft-view.tsx`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/chat/body/draft-view.tsx) 选档位会覆写 Agent 的 `model.thinking_level`。

给推理模型选了 `max` 再切回快模型，菜单仍停在 `max`。

此外，零轮 Session 切换模型或思考档位时也会出现多余的压缩提示。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 核心概念

- **思考能力**：模型在线上实际接受的 `ThinkingLevelName` 有序子集。

  完整阶梯依次为 `none`、`low`、`medium`、`high`、`xhigh`、`max`。

- **支持关闭思考**：思考能力列表包含 `"none"`，可显式关闭扩展思考。

- **非推理模型**：思考能力为 `[]` 的模型，含无推理或协议忽略参数的模型。

- **未设置与 `"none"`**：省略 `thinking_level` 保留上游默认行为。

  传入 `"none"` 则通知协议客户端主动关闭思考。

### Web 端与 CLI 的交互表现

选中支持关闭思考的混合模型时，选择器会同时提供 `none` 选项。

选中仅支持 `low`、`medium`、`high` 的模型时，菜单不显示 `xhigh` 与 `max`。

选中非推理模型或忽略参数的 `openai-chat` 模型时，输入框隐藏或禁用该控件。

禁用状态用平实文案说明当前模型不提供思考档位调节。

在 [`draft-view.tsx`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/chat/body/draft-view.tsx) 选择档位只作用于当前草稿与新 Session。

草稿选择不再改写 [`default-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/default-config.ts) 定义的 `system_config.yaml`。

在 Agent 设置页中，用户可将 `model.thinking_level` 清空回未设置状态。

在 CLI 中，`/thinking` 只接受当前模型的可用档位，超限时报错。

### 切换模型与派生子智能体

会话内切换模型或调用 `run_subagent` 时，继承档位可能超出目标模型范围。

系统不会让请求报 HTTP 400，而是按规则收敛到可用档位。

若目标模型思考能力为 `[]`，线上请求自动省略 `thinking_level`。

若通过 `PATCH /api/sessions/:id` 或 `/thinking` 显式传入超限值，服务端返回 HTTP 400。

### 仅在前缀缓存确实面临失效时提示压缩

只有当前上下文已完成至少一轮模型请求时，改档位才影响前缀缓存。

零轮 Session 修改 `thinking_level` 会直接生效，不弹压缩提示。

刚完成压缩或切换模型且尚未发新请求的上下文同样直接生效。

思考能力为空的模型永远不会触发思考档位切换压缩提示。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 目录、项目配置与 API 的能力表达

#### 内置模型目录与协议默认值

[`library/model/src/model-catalog/catalog.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model-catalog/catalog.ts) 的 `ModelCatalogEntry` 新增可选字段 `thinkingLevels`。

档位按标准阶梯排序：`none`、`low`、`medium`、`high`、`xhigh`、`max`。

[`library/model/src/model-catalog/client-protocols.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model-catalog/client-protocols.ts) 在 `fastModeProtocol` 旁新增 `protocolThinkingLevels`。

该函数按 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) `routedClientType` 返回各协议默认基线：

- `openai-chat` 与各类图像、语音、检索、向量等非对话工具协议默认返回 `[]`。

  工具协议包括 `openai-image`、`openai-embedding`、`openai-speech`、`openai-transcription`、`deepseek-webtool`、`deepseek-speech`、`deepseek-transcription` 与 `jina-webtool`。

- `openai-responses` 对未收录自定义模型默认返回 `["low", "medium", "high"]`。

  这避免了网关收到 `xhigh` 或 `max` 时返回 HTTP 400。

- `openai-chat-vllm-adapter` 默认返回 `["none", "low", "medium", "high"]`。

  这样 vLLM 模板既能收到 `{ enable_thinking: false }` 也能收到推理档位。

- 各官方直连客户端与 `mmsp` 返回对应 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 客户端支持的基线档位。

  直连协议涵盖 `anthropic-official`、`ant-messages`、`openai-official`、`google-official`、`google-genai`、`deepseek-official`、`zai-official`、`moonshot-official` 与 `minimax-official`。

具体模型与协议基线不同时，内置目录条目显式声明 `thinkingLevels`。

非推理模型填 `[]`，纯推理模型去掉 `"none"`，旗舰模型加入 `"xhigh"` 与 `"max"`。

#### Project 配置文件

[`packages/core/src/state/project-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/project-config.ts) 的 `ModelEntry` 在 `[[models]]` 表新增可选 `thinking_levels`。

[`library/model/src/model-catalog/seed.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model-catalog/seed.ts) 在初始化、添加新模型或恢复默认时写入该字段。

对于用户手动添加的自定义模型，`.project_config.toml` 中的 `thinking_levels` 保持可选：

- 条目显式配置 `thinking_levels` 时以该列表为准，设为 `[]` 代表非推理模型。

- 条目省略 `thinking_levels` 时，服务端按 `protocolThinkingLevels` 推导，不擅自改写文件。

- 若自定义模型支持 `"none"` 或 `"xhigh"`，用户可在模型设置中按条目覆盖。

#### 核心层的厂商中立边界

[`packages/core`](https://github.com/Prism-Shadow/penguin-harness/tree/main/packages/core) 不引入 [`library/model`](https://github.com/Prism-Shadow/penguin-harness/tree/main/library/model) 目录数据，不检查模型 ID 或厂商域名。

[`packages/core/src/agent.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/agent.ts) 从 `ProjectConfig` 读取 `modelEntry.thinking_levels`。

磁盘省略该字段时，核心层通过 `AgentAssembly` 接收宿主解析的协议默认值。

[`packages/core`](https://github.com/Prism-Shadow/penguin-harness/tree/main/packages/core) 内的收敛与参数省略只依赖这个 `ThinkingLevelName[]` 数组。

#### 服务端 DTO 投影

[`library/model/src/model.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model.ts) 的 `ModelInfo` 由 [`packages/server/src/api/types.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/server/src/api/types.ts) 同名导出，新增两个字段：

- `thinkingLevels`：当前模型生效的可选思考档位有序列表。

- `supportsThinkingOff`：当且仅当 `thinkingLevels` 含 `"none"` 时为 `true`。

`ModelInfo` 另带可选 `configuredThinkingLevels`，用于区分手动覆盖值与协议默认值。

### `"none"` 与未设置的精确语义

系统在配置、运行态与线上协议转换中严格区分省略参数与 `"none"`：

- **未设置 `undefined`**：Session 未固定档位，且无回退值或 `thinkingLevels` 为 `[]`。

  [`packages/core/src/llm/generative-model.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/llm/generative-model.ts) 不向 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) `UniConfig` 写入 `thinking_level`，保留上游默认行为。

- **显式 `"none"`**：在 `supportsThinkingOff` 为 `true` 的模型上选择了 `"none"`。

  `GenerativeModel.requestConfig` 将其映射为 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) `ThinkingLevel.NONE` 以关闭扩展思考。

  常见协议映射包括 Anthropic `disabled`、Gemini `thinkingBudget: 0`、Responses `effort: "none"` 与 vLLM 关闭模板。

在 [`thinking-level-select.tsx`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/model-picker/thinking-level-select.tsx) 与 [`packages/web/src/features/agents/runtime-form.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/agents/runtime-form.ts) 中，清空操作发送 `model.thinkingLevel: null`。

`PUT /api/projects/:p/agents/:a/config` 收到 `null` 时从 `system_config.yaml` 删除 `thinking_level`。

增量更新省略 `model.thinkingLevel` 时，接口保留原有的存储值。

[`project-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/project-config.ts) 的 `[default_chat]` 与 [`run-subagent.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/run-subagent.ts) 的 `SUBAGENT_THINKING_LEVELS` 同步放开 `"none"`。

### AMSP 记录稳定性

根据 [PRFC-0018](./PRFC-0018-amsp.zh.md#reference-level-explanation)，AMSP 记录词汇表默认封闭。

在 [`environment.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/interfaces/environment.ts) 与 [`project-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/project-config.ts) 放开 `"none"` 只改动配置与会话参数层。

[`packages/amsp/src/records/types.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/amsp/src/records/types.ts) 的 `AmspRecord` 不新增任何记录类型、负载字段或记录枚举值：

- [`packages/amsp/src/records/types.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/amsp/src/records/types.ts) 的 `ThinkingLevelName` 与 [`environment.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/interfaces/environment.ts) 的 `THINKING_LEVEL_NAMES` 已含 `"none"`。

- `request_begin.thinking_level` 原本就是可选字段。

- 线上发出 `UniConfig.thinking_level` 时，含 `"none"`，`request_begin` 如实记录该值。

- 线上省略 `UniConfig.thinking_level` 时，`request_begin` 同样省略该字段。

- `ModelEntry`、`ModelInfo`、`SessionRow` 与 `run_subagent` 参数均在 `AmspRecord` 之外。

### 确定性收敛规则与显式 HTTP `400` 校验

#### 继承状态与回退状态的收敛算法

针对请求档位 `requested` 与支持列表 `supported` 定义纯函数 `clampThinkingLevel`：

- 若裸 SDK 调用未传能力列表使 `supported` 为 `undefined`，返回 `requested`。

- 若 `requested` 为 `undefined` 或 `supported` 为 `[]`，返回 `undefined` 以省略线上参数。

- 分支一处理 `requested === "none"`：支持 `"none"` 时返回 `"none"`，否则返回 `undefined`。

- 分支二处理正向档位 `low` 至 `max`：仅在 `supported` 的正向档位中匹配。

  已支持则原样返回，否则优先取最近邻的更低正向档位。

  若不存在更低正向档位，则取最近邻的更高正向档位。

- 分支三处理 `supported` 无正向档位的情形：返回 `undefined`，绝不降为 `"none"`。

正向档位绝不会被收敛为 `"none"`。

不受支持的 `"none"` 也只会回退为 `undefined`，不会强行开启思考。

#### 适用收敛规则的场景

- **默认配置链解析**：[`packages/core/src/agent.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/agent.ts) 的 `configuredThinkingLevel` 按 `thinkingLevels` 收敛默认配置链。

  当模型 `thinkingLevels` 为 `[]` 时，结果解析为 `undefined`。

- **会话内切换模型**：[`sessions.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/server/src/http/routes/sessions.ts) 与 [`session-manager.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/server/src/runtime/session-manager.ts) 在切换模型时收敛超限固定值。

  若收敛结果为 `undefined`，则将固定值清空为 `null` 并返回新 `SessionInfo`。

- **子会话派生**：[`run-subagent.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/run-subagent.ts) 将继承值或合法 `ThinkingLevelName` 参数按子模型能力收敛。

  这样父模型无需掌握目录细节，也不会触发子会话 HTTP 400。

  `ThinkingLevelName` 之外的非法字符串仍按工具参数错误拒绝。

#### 适用显式 HTTP `400` 校验的场景

- **修改会话接口**：向 [`sessions.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/server/src/http/routes/sessions.ts) 的 `PATCH /api/sessions/:id` 传入 `null` 会清空固定值。

  传入超出当前模型 `thinkingLevels` 的档位时，返回 HTTP `400` `invalid_thinking_level`。

- **创建会话接口**：[`packages/server/src/api/types.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/server/src/api/types.ts) 的 `SessionCreateRequest.thinkingLevel` 超限时返回 HTTP `400` `invalid_thinking_level`。

  省略 `SessionCreateRequest.thinkingLevel` 则保持新创建的 Session 未固定档位。

- **CLI 参数与命令**：[`thinking-command.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/cli/src/thinking-command.ts) 的 `--thinking` 与 `/thinking` 对照 `thinkingLevels` 校验并快速报错。

### Web 输入框、草稿作用域与零轮压缩守卫

#### 草稿输入框作用域收窄

在 [`packages/web/src/features/chat/body/draft-view.tsx`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/chat/body/draft-view.tsx) 中，草稿选档位只更新草稿状态，不再写 Agent 配置。

手动选过草稿档位后再切模型时，草稿档位按新模型 `thinkingLevels` 收敛。

未手动选过草稿档位时，展示值按新模型重新计算默认回退结果。

发送首条消息创建 Session 时，手动选定的草稿档位作为初始固定值提交。

#### 活跃会话选择器与非推理模型展示

[`thinking-level-select.tsx`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/model-picker/thinking-level-select.tsx) 读取当前模型的 `thinkingLevels`，不再用 [`thinking-level.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/model-picker/thinking-level.ts) 静态常量。

当 `thinkingLevels` 为空时，输入框隐藏或禁用控件并跳过 `needsThinkingSwitchConfirm`。

#### 修复零轮 Session 上的误导性压缩警告

[`thinking-level.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/model-picker/thinking-level.ts) 的 `prefixCacheAtRisk` 与 [`packages/cli/src/commands/chat.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/cli/src/commands/chat.ts) 的 `/thinking` 检查当前上下文是否跑过请求：

- 尚未发送过任何消息的零轮 Session 没有上游前缀缓存与可压缩历史。

- 刚完成压缩或 `POST /switch-model` 且未发新请求的上下文也没有未压缩轮次。

这两种情形下，Web 端切换思考档位直接生效，不弹压缩确认框。

CLI 同样只输出普通确认信息，不再建议执行 `/compact`。

## Invariants
[invariants]: #invariants

### 核心思考调度保持厂商中立

> 无论模型定义或网关协议如何演进，核心引擎只依据声明式的模型配置解析并传递[思考能力](./PRFC-0040-model-thinking-capabilities.zh.md#guide-level-explanation)，绝不检查模型标识符、供应商名称或网关主机地址。

这条性质守住了模型知识与请求执行之间的边界。

内置预设与协议默认值的推导属于模型目录与项目配置初始化层。

核心引擎只读取模型条目上已经声明好的能力集合。

打破这条约束会迫使后续每个新模型家族或网关特例都去修改核心执行逻辑。

### 暴露的思考档位受限于模型能力

> 无论调用方通过交互选择器、命令行还是会话固定接口操作模型，可选项都绝不超出该模型的[思考能力](./PRFC-0040-model-thinking-capabilities.zh.md#guide-level-explanation)，且继承而来的回退档位在发往线上前必然收敛至该集合之内。

提供底层模型或协议拒绝的档位，会把正常选择变成 HTTP 400 或静默空操作。

超限的显式指定在边界直接报错，切换或派生的继承值则按规则收敛。

打破这条约束会让静默失效的按钮与可避免的网关报错重新出现。

### 模型思考能力不新增 AMSP 记录

> 无论[思考能力](./PRFC-0040-model-thinking-capabilities.zh.md#guide-level-explanation)及[支持关闭思考](./PRFC-0040-model-thinking-capabilities.zh.md#guide-level-explanation)如何配置或收敛，[AMSP 事件流与 Trace 记录词汇表](./PRFC-0018-amsp.zh.md#reference-level-explanation)都不增加任何新记录类型、负载字段或枚举值。

所有 Trace 回放器与 AMSP 事件流消费方都依赖封闭稳定的消息词汇表。

请求开始记录已能在线上发送思考档位时记录该值，并在省略时留空。

模型能力本身留在配置文件与 HTTP 接口元数据中。

打破这条约束会把事件日志之外的配置元数据强加给所有流式消费方。

## Drawbacks
[drawbacks]: #drawbacks

后续更新 [`catalog.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model-catalog/catalog.ts) 内置模型时，除价格、窗口与视觉能力外还需核对思考档位。

手动添加的 `openai-responses` 模型默认开放前三档，支持 `none` 或 `xhigh` 时需手动开启。

草稿选择与 Agent 设置解耦后，修改永久默认档位需前往 Agent 设置页保存。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

**协议默认基线加单模型覆盖**：按 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 客户端推导默认值，自定义模型开箱可用。

[`catalog.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model-catalog/catalog.ts) 与 `.project_config.toml` 的单模型覆盖则能表达 `"none"` 或 `xhigh`。

**继承收敛加显式校验**：若切换模型或子会话因继承值超限报错，流程就会中断。

对继承值做收敛保证切换顺滑，而 `PATCH` 与 `/thinking` 返回 HTTP 400 能拦截笔误。

**备选方案：全部交给 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 静默降级**：通用 `OpenaiResponsesClient` 面向各类网关上的任意模型 ID。

[MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 无法得知第三方模型是否接受 `xhigh` 或 `none`，前端也仍需元数据隐藏无效项。

**备选方案：保留草稿页直写 Agent 配置**：草稿选择直接写进 `system_config.yaml` 会污染跨模型共享状态。

将永久默认值留在 Agent 设置与 `[default_chat]` 中，与模型和审批模式规则一致。

**不改动的代价**：`openai-responses` 网关用户继续在 `xhigh` 与 `max` 上遇到 HTTP 400。

同时 `openai-chat` 用户继续收到无效压缩弹窗，混合模型依然无法关闭思考。

## Prior art
[prior-art]: #prior-art

[`library/model/src/model-catalog/client-protocols.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model-catalog/client-protocols.ts) 的 `fastModeProtocol` 已按 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) `routedClientType` 在请求前推导协议支持。

[`project-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/project-config.ts) 的 `vision` 与 `max_tokens` 已采用从 [`catalog.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model-catalog/catalog.ts) 写入配置的模式。

这使 [`packages/core`](https://github.com/Prism-Shadow/penguin-harness/tree/main/packages/core) 始终保持厂商中立。

Cursor、Zed Assistant 与 OpenRouter Playground 等工具同样按模型能力裁剪推理菜单。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- 既有 Project 存有早于 `thinking_levels` 保存的 `.project_config.toml` 文件。

  未带该字段的预设行应否读取 [`catalog.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model-catalog/catalog.ts)，还是仅按 `protocolThinkingLevels` 推导？

  遵循仓库向后兼容原则，实现 PR 会在修改磁盘读取前列出方案由用户决定。

- 模型设置页中，`thinking_levels` 应直接展示在卡片上，还是收纳进高级设置区？

- 当 `thinkingLevels` 为 `[]` 时，输入框应隐藏思考按钮，还是展示带提示的禁用徽标？

## Future possibilities
[future-possibilities]: #future-possibilities

模型条目具备思考能力列表后，整数预算服务商可将档位映射为可选预算预设。

这一扩展无需改动 [`packages/core`](https://github.com/Prism-Shadow/penguin-harness/tree/main/packages/core) 接口。

接入 OpenRouter 或 vLLM `/models` 元数据发现后，添加自定义模型可自动预填 `thinking_levels`。

---

## Changes

### v1.0.0

- 初始版本。
