# PRFC-0040 模型思考能力

[English](PRFC-0040-model-thinking-capabilities.md)

- Feature Name: `model-thinking-capabilities`
- Start Date: 2026-11-30

## Summary
[summary]: #summary

本 RFC 将可选思考档位绑定到每个模型与协议的实际能力，不再对所有模型展示固定的五档菜单。

内置模型目录与 `.project_config.toml` 的 `[[models]]` 条目声明模型接受的思考档位，支持关闭扩展思考的模型显式包含 `"none"`。

自定义模型省略该列表时，按所路由的 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 协议客户端在线上实际发送的能力提供安全基线。

当 Session、Agent 与 Project `[default_chat]` 均未指定思考档位时，解析结果保持未设置（`undefined`），不在请求中发送 `thinking_level` 以保留模型原生默认行为；核心引擎保持厂商中立，AMSP 不新增任何记录类型或字段。

## Motivation
[motivation]: #motivation

### 固定五档列表在不同网关与模型上频繁失效

目前 Web App 与 CLI 对所有模型统一提供 `low`、`medium`、`high`、`xhigh` 与 `max` 五个档位。

内置模型目录与 `.project_config.toml` 均未记录模型是否支持推理控制或接受哪些档位。

日常使用中，这会带来四个问题：

第一，当所路由的 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 协议客户端在线上并不发送 `thinking_level`（例如目前除 Mistral 外的通用 Chat Completions 路由）时，界面依然展示全部五档。

修改该选择器在线上不会发出任何参数，却仍弹出对话框建议用户先执行 `/compact`。

第二，OpenRouter 与 ModelScope 等 OpenAI Responses 网关会将 `reasoning.effort` 原样转发给上游，不做服务端降级。

在仅支持 `low`、`medium`、`high` 的模型上选 `xhigh` 或 `max` 会触发 HTTP 400，非推理模型收到任意 `reasoning.effort` 同样返回 HTTP 400。

第三，Web 选择器与 CLI `/thinking` 隐藏了 `"none"`，Agent 运行时设置表单也无法将已保存的档位清空回未设置状态。

Claude、Gemini Flash、GPT-5、GPT-6、Qwen3 与 GLM 等混合推理模型均支持关闭扩展思考以换取更快响应，且 vLLM 的 Qwen3 聊天模板必须收到 `"none"` 才会下发 `{ enable_thinking: false }`。

第四，在 Web 草稿输入框选档位会直接改写 Agent `system_config.yaml` 中的 `model.thinking_level`；而在未配置时硬编码回落到 `"medium"`，会让档位阶梯为 `["low", "high", "max"]` 的模型（如 `DeepSeek-V4.1`、`GLM-5.3`、`Kimi-K3`）偏离原生默认行为，若再优先向下收敛更会被静默压低到最低档 `"low"`。

此外，尚未发生任何对话的零轮 Session 在切换模型或思考档位时，也会在没有缓存历史的情况下弹出多余的压缩警告。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 核心概念

- **思考能力**：模型在线上实际接受的标准思考档位（`none`、`low`、`medium`、`high`、`xhigh`、`max`）有序子集。

- **支持关闭思考**：模型的思考能力列表中包含 `"none"`，允许显式关闭扩展思考。

- **非推理模型**：思考能力为 `[]` 的模型，包括本身不开放推理控制的模型，或所路由协议客户端不发送思考参数的模型。

- **未设置与 `"none"`**：保持 `thinking_level` 未设置（`undefined`）会在线上省略该参数，沿用服务商原生默认行为；显式设为 `"none"` 则指示协议客户端主动关闭扩展思考。

### Web App 与 CLI 的交互表现

选中支持关闭思考的混合模型时，输入框选择器在可用推理档位旁一并提供 `none`。

选中仅支持 `low`、`medium`、`high` 的 Responses 网关模型时，`xhigh` 与 `max` 不再出现。

选中非推理模型或协议客户端不传输思考参数的路由时，输入框隐藏或禁用思考控件，并用平实文案说明当前模型不提供可调节的思考档位。

在 Web 草稿输入框中选择档位仅作用于当前草稿及由此创建的新 Session，不再改写 Agent 已保存的 `system_config.yaml`。

在 Agent 设置页中，用户可将 `model.thinking_level` 清空回未设置状态，使新建会话遵循 `[default_chat]` 或模型原生默认行为。

在 CLI 中，`/thinking` 列出当前模型支持的档位，并在收到不支持的档位时报错并列出合法选项。

### 未设置默认态、切换模型与派生子会话

当 Session、Agent 的 `system_config.yaml` 与 Project `[default_chat]` 均未设置思考档位时，Session 保持 `thinking_level` 为未设置（`undefined`），在线上省略该参数，让每个模型运行在服务商原生默认档位。

当存在显式配置或继承而来的档位（来自 Agent 配置、Project `[default_chat]`、草稿或会话内模型切换，或 `run_subagent` 调用）时，该档位可能不在目标模型的能力列表中。

系统不会让请求直接报 HTTP 400，也不会在 `["low", "high", "max"]` 模型上把 `"medium"` 静默压低到 `"low"`，而是将正向档位收敛到距离最近的可用正向档位，距离相等时向更高档位取整（因此 `"medium"` 在 `["low", "high", "max"]` 上收敛为 `"high"`）。

若目标模型不接受任何思考参数（`[]`），系统在线上省略 `thinking_level`。

若调用方通过 `PATCH /api/sessions/:sessionId`、`POST /api/projects/:projectId/agents/:agentId/sessions` 或 CLI `/thinking` 显式指定超出模型能力的档位，服务端直接返回 HTTP 400。

### 仅在前缀缓存面临失效时提示压缩

只有当前开启的上下文至少跑过一轮模型请求后，修改思考档位才会影响上游前缀缓存。

零轮 Session 修改 `thinking_level` 会立即生效，不弹出压缩警告。

刚完成压缩或模型切换、尚未发出下一轮请求的上下文同样直接生效。

思考能力为空（`[]`）的模型永远不会触发思考档位切换压缩提示。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 目录、项目配置与 API 的能力表达

#### 内置模型目录与协议基线

内置模型目录中的每个预设条目均可声明可选的 `thinkingLevels` 有序子集，取值遵循 `none`、`low`、`medium`、`high`、`xhigh`、`max` 顺序。

除目录预设外，模型层按所路由的 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 客户端类型定义协议基线，如实反映该协议客户端在线上实际发送的参数：

- 不发送 `thinking_level` 或面向非对话端点的协议客户端（图像、向量、语音、转写与网页工具客户端，以及在所路由 MMSP 客户端尚未映射推理参数期间的通用 Chat Completions 路由）返回 `[]`。

- 通用 Responses 协议客户端对未收录的自定义模型默认返回 `["low", "medium", "high"]`，避免第三方网关因 `xhigh` 或 `max` 返回 HTTP 400。

- vLLM 聊天模板适配客户端默认返回 `["none", "low", "medium", "high"]`，使模板既能接收 `{ enable_thinking: false }` 也能接收推理档位。

- 各官方直连客户端与原生 MMSP 端点返回各自 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 协议客户端在线上支持的基线档位。

由于协议基线直接对应所路由 MMSP 客户端的线端能力，若日后 MMSP 在通用 Chat Completions 等客户端上支持映射 `reasoning_effort`，只需同步更新对应协议基线，无需改动 `.project_config.toml` 结构或核心引擎。

当具体模型与协议基线不同时，内置目录条目显式声明 `thinkingLevels`：非推理模型设为 `[]`，强制推理模型省略 `"none"`，稀疏阶梯模型（如 `["low", "high", "max"]`）精确列出自身档位，旗舰推理模型加入 `"xhigh"` 与 `"max"`。

#### Project 配置文件

`.project_config.toml` 中的每条 `[[models]]` 记录新增可选的 `thinking_levels` 数组。

初始化 Project、从目录添加模型或恢复模型默认值时，系统将目录中的 `thinking_levels` 写入配置。

对于自定义模型或既有 `[[models]]` 条目，磁盘上的 `thinking_levels` 保持可选：

- 当 `[[models]]` 条目显式包含 `thinking_levels` 时，以该列表为准（包括代表非推理模型的 `[]`）。

- 当 `[[models]]` 条目省略 `thinking_levels` 时，宿主层按所路由协议基线推导有效能力，不擅自改写 `.project_config.toml`。

- 当自定义模型支持额外档位时，用户可通过模型设置接口与界面按条目覆盖 `thinking_levels`。

#### 核心引擎的厂商中立边界

核心引擎不引入内置模型目录表，也不检查模型 ID、供应商 ID 或网关域名。

核心组装逻辑仅从当前模型的 Project 配置条目读取 `thinking_levels`，磁盘省略时接收宿主层传入的协议基线。

核心引擎内的全部档位收敛与线端省略逻辑，仅依赖这一解析后的能力数组。

#### 服务端 HTTP 模型元数据

服务端 HTTP 接口返回的模型元数据在每个模型条目上暴露两个解析字段：

- `thinkingLevels`：该模型当前生效的可选思考档位有序列表。

- `supportsThinkingOff`：当且仅当 `thinkingLevels` 包含 `"none"` 时为 `true`。

模型设置载荷同时提供可选的 `configuredThinkingLevels`，便于设置表单区分用户手动覆盖值与协议默认基线。

### 未设置与显式 `"none"` 的语义边界

系统在配置、运行态与线端协议转换中严格区分省略参数与显式 `"none"`：

- **未设置（`undefined`）**：Session、Agent 的 `system_config.yaml` 与 Project `[default_chat]` 均未指定档位，或模型 `thinkingLevels` 为 `[]`。

  LLM 请求构造器在 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) `UniConfig` 中省略 `thinking_level`，保留模型在服务商侧的原生默认行为，而不再凭空注入 `"medium"` 回退值。

- **显式 `"none"`**：调用方或配置在 `supportsThinkingOff` 为 `true` 的模型上显式选择了 `"none"`。

  LLM 请求构造器将 `"none"` 映射为 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) `UniConfig` 中的 `ThinkingLevel.NONE`，在线上主动关闭扩展思考（例如 Anthropic `disabled`、Gemini `thinkingBudget: 0`、OpenAI Responses `effort: "none"` 或 vLLM `{ enable_thinking: false }`）。

在 Agent 运行时设置表单中清空思考档位会向 `PUT /api/projects/:projectId/agents/:agentId/config` 发送 `model.thinkingLevel: null`，从 `system_config.yaml` 删除 `thinking_level`；增量更新省略 `model.thinkingLevel` 时则保留原有存储值。

Project `[default_chat].thinking_level` 与 `run_subagent` 工具的可选思考参数同样允许传入 `"none"`。

### AMSP 记录稳定性

根据 [PRFC-0018](./PRFC-0018-amsp.zh.md#reference-level-explanation)，AMSP 记录词汇表保持封闭。

在配置与会话参数中放开 `"none"` 仅涉及配置文件与 API 参数结构，持久化与流式传输的 AMSP 记录不新增任何记录类型、负载字段或枚举值：

- AMSP 的 `ThinkingLevelName` 本就包含 `"none"`，`request_begin.thinking_level` 本就是可选字段。

- 当线上发出 `UniConfig.thinking_level`（含 `"none"`）时，`request_begin` 如实记录该值；当线上省略 `UniConfig.thinking_level` 时，`request_begin` 同样省略 `thinking_level`。

- 模型能力列表、Session 固定值、Agent 默认配置与 `run_subagent` 参数均留在 AMSP 记录之外。

### 确定性收敛规则与显式 HTTP `400` 校验

#### 已配置与继承档位的收敛规则

针对显式配置或继承而来的 `requested` 档位（`ThinkingLevelName | undefined`）与目标模型的 `supported` 能力列表（`readonly ThinkingLevelName[] | undefined`），定义收敛规则 `clampThinkingLevel(requested, supported)`：

- 若 `supported` 为 `undefined`（例如未附带能力元数据的底层 SDK 直接调用），原样返回 `requested`。

- 若 `requested` 为 `undefined` 或 `supported` 为空数组 `[]`，返回 `undefined`，使 `thinking_level` 不发往线上。

- **当 `requested === "none"` 时**：若 `supported` 包含 `"none"` 则返回 `"none"`；否则返回 `undefined`，绝不强行开启正向思考档位。

- **当 `requested` 为正向档位**（`low`、`medium`、`high`、`xhigh`、`max`）时：仅按标准序位（`low` = 0、`medium` = 1、`high` = 2、`xhigh` = 3、`max` = 4）检查 `supported` 中的正向档位：

  - 若 `requested` 已在 `supported` 中，原样返回 `requested`。

  - 否则，选取 `supported` 中序位距离 `|index(candidate) - index(requested)|` 最小的正向档位；若距离相等则向更高档位取整（例如 `"medium"` 在 `["low", "high", "max"]` 上收敛为 `"high"`，而 `"xhigh"` 在 `["low", "medium", "high"]` 上收敛为 `"high"`）。

- **当 `supported` 不含任何正向档位**（如仅含 `["none"]`）时，正向 `requested` 返回 `undefined`，绝不收敛为 `"none"`。

#### 适用收敛规则的场景

- **已配置默认值解析**：当 Agent 的 `model.thinking_level` 或 Project `[default_chat].thinking_level` 显式设置了默认档位时，核心组装将其按当前模型的 `thinkingLevels` 收敛。

  当 Agent 配置与 Project `[default_chat]` 均未设置档位时，不合成任何默认档位，未固定的级别保持 `undefined`。

- **会话内切换模型**：`POST /api/sessions/:sessionId/switch-model` 将已有 Session 思考固定值按目标模型的 `thinkingLevels` 收敛；若收敛结果为 `undefined`，则将 Session 固定值清空为 `null` 并返回更新后的会话元数据。

- **子会话派生**：`run_subagent` 将继承档位或合法的 `ThinkingLevelName` 参数按子模型的 `thinkingLevels` 收敛，防止不掌握目录细节的父 Agent 在子 Session 上触发上游 HTTP 400。

  不在 `ThinkingLevelName` 内的非法字符串仍按工具参数校验错误拒绝。

#### 适用显式 HTTP `400` 校验的场景

- **修改会话接口**：向 `PATCH /api/sessions/:sessionId` 传入 `thinkingLevel: null` 会清空会话固定值；传入当前模型 `thinkingLevels` 之外的档位则返回 HTTP `400` `invalid_thinking_level` 并列出可用档位。

- **创建会话接口**：向 `POST /api/projects/:projectId/agents/:agentId/sessions` 显式传入超出目标模型 `thinkingLevels` 的 `thinkingLevel` 时返回 HTTP `400` `invalid_thinking_level`；省略 `thinkingLevel` 则保持新建 Session 未固定档位。

- **CLI 参数与命令**：`--thinking` 与 `/thinking` 对照目标模型的 `thinkingLevels` 校验，不兼容时立即报错。

### Web 输入框、草稿作用域与零轮压缩守卫

#### 草稿输入框作用域

在 Web 草稿输入框中选择思考档位仅更新本地草稿状态，不再调用 `PUT /api/projects/:projectId/agents/:agentId/config` 改写 Agent 配置。

若用户在选定草稿档位后切换草稿模型，该草稿选择按新模型的 `thinkingLevels` 收敛。

若用户未在草稿中手动选过档位，输入框在 Agent 或 Project `[default_chat]` 配有默认值时展示收敛后的默认值，均未配置时展示未设置默认态。

发送首条消息创建 Session 时，用户手动选定的草稿档位作为初始 `thinkingLevel` 固定值提交；未手动选择时省略 `thinkingLevel`。

#### 活跃会话选择器与非推理模型展示

活跃会话的思考选择器仅渲染当前模型的 `thinkingLevels`。

当 `thinkingLevels` 为空（`[]`）时，输入框隐藏或禁用思考控件并给出平实说明，且绝不触发压缩确认。

#### 消除零轮上下文上的误导性压缩提示

Web App 与 CLI `/thinking` 均检查当前开启的上下文是否已执行过至少一轮模型请求：

- 尚未发送任何模型请求的全新零轮 Session 没有上游前缀缓存与可压缩历史。

- 刚完成压缩或模型切换、自该边界起尚未发出模型请求的上下文同样没有未压缩轮次。

这两种情形下，修改 `thinking_level` 直接生效，既不弹出压缩确认框，也不打印 `/compact` 提示。

## Invariants
[invariants]: #invariants

### 核心思考调度保持厂商中立

> 无论模型定义或网关协议如何演进，核心引擎只依据声明式的模型配置解析并传递[思考能力](./PRFC-0040-model-thinking-capabilities.zh.md#guide-level-explanation)，绝不检查模型标识符、供应商名称或网关主机地址。

这条性质守住了模型知识与请求执行之间的边界。

内置目录预设与协议基线属于模型目录与 Project 配置层，核心引擎只读取模型条目上解析完成的能力列表。

打破这条约束会迫使后续每个新模型家族或网关特例都去修改核心执行逻辑。

### 暴露的思考档位受限于模型能力

> 无论调用方通过交互选择器、命令行还是会话固定接口操作模型，可选项都绝不超出该模型的[思考能力](./PRFC-0040-model-thinking-capabilities.zh.md#guide-level-explanation)，且已配置或继承而来的档位在发往线上前必然收敛至该集合之内。

提供当前模型或协议客户端拒绝的档位，会把常规选择变成 HTTP 400 错误或静默空操作。

未配置档位的 Session 在线上省略 `thinking_level` 以保留服务商原生默认行为，超限的显式指定在边界快速报错，已配置或继承档位则按确定性规则收敛。

打破这条约束会让静默失效的控件、意外的推理降档与可避免的网关报错重新出现。

### 模型思考能力不新增 AMSP 记录

> 无论[思考能力](./PRFC-0040-model-thinking-capabilities.zh.md#guide-level-explanation)及[支持关闭思考](./PRFC-0040-model-thinking-capabilities.zh.md#guide-level-explanation)如何配置或收敛，[AMSP 事件流与 Trace 记录词汇表](./PRFC-0018-amsp.zh.md#reference-level-explanation)都不增加任何新记录类型、负载字段或枚举值。

所有 Trace 回放器与 AMSP 事件流消费方都依赖封闭稳定的消息词汇表。

请求开始记录已能在线上发送思考档位时记录该值并在省略时留空，模型能力元数据则留在配置文件与 HTTP 接口响应中。

打破这条约束会把事件日志之外的配置元数据强加给所有回放与流式消费方。

## Drawbacks
[drawbacks]: #drawbacks

后续在内置目录中新增或更新推理模型时，除价格、上下文窗口与视觉支持外，还需一并核对支持的思考档位。

未收录的自定义 Responses 模型默认开放 `low`、`medium`、`high` 三档，若自定义端点支持 `none` 或 `xhigh`，所有者需在模型设置中手动勾选。

草稿选择与 Agent 设置解耦后，修改永久默认档位需前往 Agent 设置页保存，不再通过草稿输入框顺带改写。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **未配置时保持未设置，而非凭空回落到 `"medium"`**：在 Agent 与 Project `[default_chat]` 均未设置档位时强行注入 `"medium"`，会覆盖各服务商的原生默认行为；若再优先向下收敛，还会把 `["low", "high", "max"]` 模型（如 `DeepSeek-V4.1`、`GLM-5.3`、`Kimi-K3`）静默压低到 `"low"`。

  让未配置 Session 保持 `undefined` 能原样保留各模型的原生默认行为；而对显式继承的 `"medium"` 采用最近邻正向收敛并在等距时向高档取整，会将其落到 `"high"` 而非最低推理档位。

- **绑定 MMSP 线端能力的协议基线加单模型覆盖**：按所路由 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 客户端实际发送的能力推导默认基线，既让自定义模型开箱可用，也能在协议客户端日后新增推理参数支持时自然衔接。

  内置目录与 `.project_config.toml` 的单模型覆盖则精确表达 `"none"` 开关、稀疏档位阶梯或 `xhigh`、`max` 上限。

- **收敛继承档位并对显式越界快速报错**：若在 `POST /api/sessions/:sessionId/switch-model` 或 `run_subagent` 中因继承档位缺失而直接报错，日常跨模型切换就会中断。

  对继承档位做收敛保证了切换与子会话顺畅衔接，而在直接 `PATCH`、创建会话或 `/thinking` 时返回 HTTP 400 能第一时间拦截显式笔误。

- **仅在 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 内部静默收敛**：通用 Responses 客户端面向 OpenRouter、ModelScope 与自建代理上的任意第三方模型 ID。

  [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 无法得知上游模型是否接受 `xhigh` 或 `none`，且 Web App 与 CLI 在发请求前本就需要能力列表来渲染菜单。

- **保留草稿输入框直写 Agent 配置**：把草稿选择写进 `system_config.yaml` 会污染跨模型共享的 Agent 状态；将永久默认值留在 Agent 设置与 `[default_chat]` 中，与模型选择和审批模式的作用域规则一致。

- **维持现状**：Responses 网关用户继续在 `xhigh` 与 `max` 上遇到 HTTP 400，不发思考参数的路由继续弹出无效压缩提示，混合模型依然无法关闭扩展思考。

## Prior art
[prior-art]: #prior-art

模型层的快速模式协议检测已在发起网络请求前按所路由的 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 客户端类型推导协议支持。

`.project_config.toml` 中的 `vision` 与 `max_tokens` 字段确立了将模型特性从内置目录写入 Project 配置、使核心引擎保持厂商中立的分层模式。

Cursor、Zed Assistant 与 OpenRouter Playground 等多供应商编程工具同样按模型能力裁剪推理控件，并在未显式指定时保留服务商默认行为。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- 既有 Project 存有早于 `thinking_levels` 保存的 `.project_config.toml` 文件，既有 Agent 的 `system_config.yaml` 中也可能带有预置的 `thinking_level`。

  未带该字段的预设模型行在读取时是否回查内置目录、还是仅按协议基线推导直至恢复默认，将在实现评审中遵循仓库向后兼容规则定稿。

- 在模型设置页中，`thinking_levels` 应直接展示在模型行上，还是收纳进高级配置区域？

- 当 `thinkingLevels` 为 `[]` 时，输入框应彻底隐藏思考控件，还是显示附带平实原因说明的禁用控件？

## Future possibilities
[future-possibilities]: #future-possibilities

模型条目声明思考能力后，采用整数 Token 预算的服务商可将离散档位映射为可选的数值预算预设，而无需改动核心引擎契约。

接入 OpenRouter 或 vLLM `/models` 端点的模型元数据发现后，添加自定义模型时可自动预填 `thinking_levels`。

---

## Changes

### v1.0.0

- 初始版本。
