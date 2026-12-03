# PRFC-0040 模型思考能力

[English](PRFC-0040-model-thinking-capabilities.md)

- Feature Name: `model-thinking-capabilities`
- Start Date: 2026-11-30
- Category: Harness / Agent

## Summary
[summary]: #summary

本 RFC 将可选思考档位绑定到每个模型与协议的实际能力，不再对所有模型展示固定的五档菜单。

内置模型目录与 `.project_config.toml` 的 `[[models]]` 条目声明模型接受的思考档位，支持关闭扩展思考的模型显式包含 `"none"`。

当未收录的自定义模型省略该列表时，通用/代理协议客户端与路由至自定义 `base_url` 的官方直连客户端默认保守回退为 `[]`（按需显式开启），不在任意第三方中转站上猜测推理支持；命中模板的 `openai-chat-vllm-adapter` 与指向官方默认端点的官方直连客户端则继承各自基线。

当模型的有效思考能力不含正向推理档位（包括 `[]`）时，系统在线上省略 `UniConfig.thinking_summary`（有效能力为 `[]` 时同时省略 `UniConfig.thinking_level` 与 `UniConfig.thinking_summary`）。

当 Session、Agent 与 Project `[default_chat]` 均未指定思考档位时，解析结果保持未设置（`undefined`），省略 `UniConfig.thinking_level` 以避免注入合成推理档位；若已配置或显式开启的端点仍在运行时以 HTTP 400 或 422 拒绝思考参数，系统不增加思考专属重试，原样透传上游报错。

核心引擎在思考调度上保持厂商中立，AMSP 不新增任何记录类型、负载字段或枚举值。

## Motivation
[motivation]: #motivation

### 固定五档列表在不同网关与模型上频繁失效

目前 Web App 与 CLI 对所有模型统一提供 `low`、`medium`、`high`、`xhigh` 与 `max` 五个档位。

内置模型目录与 `.project_config.toml` 均未记录模型是否支持推理控制或接受哪些档位。

日常使用中，这会带来五个问题：

第一，当所路由的 MMSP 协议客户端在线上并不发送 `thinking_level`（例如目前除 Mistral 外的通用 Chat Completions 路由）时，界面依然展示全部五档。

修改该选择器在线上不会发出任何参数，却仍弹出对话框建议用户先执行 `/compact`。

第二，OpenRouter、ModelScope 等 OpenAI Responses 网关以及自定义 `ant-messages` 或 `base_url` 第三方中转站会将 `reasoning.effort` 或 `thinking` 参数原样转发给上游，不做服务端降级。

在仅支持 `low`、`medium`、`high` 的模型上选 `xhigh` 或 `max` 会触发 HTTP 400，非推理模型或严格中转站在收到任意思考参数（`thinking_level` 或 `thinking_summary`）时同样会返回 HTTP 400 或 422。

第三，Web 选择器与 CLI `/thinking` 隐藏了 `"none"`，Agent 运行时设置表单也无法将已保存的档位清空回未设置状态。

协议适配器支持关闭或最小化扩展思考的混合推理模型（如 Claude、Gemini Flash、GPT-5、GPT-6 与 Qwen3）无法暴露 `"none"` 以换取更快响应，且 vLLM 的 Qwen3 聊天模板必须收到 `"none"` 才会下发 `{ enable_thinking: false }`。

第四，在 Web 草稿输入框选档位会直接改写 Agent `system_config.yaml` 中的 `model.thinking_level`；而在未配置时硬编码回落到 `"medium"`，会让档位阶梯为 `["low", "high", "max"]` 的模型（如 `DeepSeek-V4.1`、`GLM-5.3`、`Kimi-K3`）偏离默认行为，若再优先向下收敛更会被静默压低到最低档 `"low"`。

此外，尚未发生任何对话的零轮 Session 在切换模型或思考档位时，也会在没有缓存历史的情况下弹出多余的压缩警告。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 核心概念

- **思考能力**：模型条目在其所路由协议客户端上作为独立可选项暴露的标准思考档位有序子集（严格遵循 `none`、`low`、`medium`、`high`、`xhigh`、`max` 标准顺序）。

- **支持关闭思考**：模型的思考能力列表中包含 `"none"`，表明该模型与所路由协议客户端支持关闭（或设为最小化）扩展思考，而不会将 `"none"` 重新收敛回正向档位。

- **无可调节思考档位（`[]`）**：思考能力为空列表，涵盖非推理模型、尚未显式开启的未收录通用/中转路由，以及强制推理但不开放强度参数的路由。当有效思考能力为 `[]` 时，系统在线上同时省略 `UniConfig.thinking_level` 与 `UniConfig.thinking_summary`。

- **未设置与 `"none"`**：在暴露正向推理档位的模型上，保持 `thinking_level` 未设置（`undefined`）会省略 `UniConfig.thinking_level`，同时保留 `UniConfig.thinking_summary` 以流式返回思考摘要；显式设为 `"none"` 则发送 `ThinkingLevel.NONE`（并省略 `UniConfig.thinking_summary`），在支持该能力的路由上主动关闭扩展思考。

### Web App 与 CLI 的交互表现

选中支持关闭思考的混合模型时，输入框选择器在可用推理档位旁一并提供 `none`。

选中仅支持 `low`、`medium`、`high` 的 Responses 网关目录模型时，`xhigh` 与 `max` 不再出现。

选中有效思考能力为 `[]` 的模型（如目录中的非推理模型、尚未显式开启的未收录通用/中转模型，或协议客户端不传输思考参数的路由）时，输入框隐藏或禁用档位选择，并用平实文案说明当前模型不提供可调节的思考档位；所有者可在模型设置中按需勾选支持的档位以显式开启。

在 Web 草稿输入框中选择档位仅作用于当前草稿及由此创建的新 Session，不再改写 Agent 已保存的 `system_config.yaml`。

在 Agent 设置页中，用户可将 `model.thinking_level` 清空回未设置状态，使新建会话遵循 `[default_chat]` 或在线上保持 `thinking_level` 未设置。

在 CLI 中，`/thinking` 列出当前模型支持的档位，并在收到不支持的档位时报错并列出合法选项。

若已配置或显式开启的端点仍在运行时以 HTTP 400 或 422 拒绝思考参数，系统不增加思考专属重试并原样透传上游报错；用户可在模型设置中直接修改 `thinking_levels`（例如设为 `[]` 或移除不支持的档位）显式解决端点兼容性问题。

### 未设置默认态、切换模型与派生子会话

当 Session、Agent 的 `system_config.yaml` 与 Project `[default_chat]` 均未设置思考档位时，Session 保持 `thinking_level` 为未设置（`undefined`），省略 `UniConfig.thinking_level`，而不再注入合成的 `"medium"` 档位。

当存在显式配置或继承而来的偏好档位（按 `Session 固定值 -> Agent 配置 -> Project [default_chat]` 单次解析，或来自草稿及会话内模型切换，或来自 `run_subagent` 调用）时，胜出的偏好档位可能不在目标模型的能力列表中。

针对已配置默认值、模型切换与子会话派生，系统会将正向档位收敛到距离最近的可用正向档位，距离相等时向更高档位取整（因此 `"medium"` 在 `["low", "high", "max"]` 上收敛为 `"high"`）。

当收敛结果为 `undefined`（例如目标模型能力为 `[]`，或在不支持 `"none"` 的模型上请求了 `"none"`）时：在当前模型的单遍请求解析或 `run_subagent` 派生中，请求直接省略 `UniConfig.thinking_level`，不再回退读取更低优先级的配置档位（若目标不含正向推理档位，也一并省略 `UniConfig.thinking_summary`）；而在草稿或会话内切换模型时，不兼容的固定值清空回目标模型上的未固定默认继承态。

若调用方通过 `PATCH /api/sessions/:sessionId`、`POST /api/projects/:projectId/agents/:agentId/sessions` 或 CLI `/thinking` 显式指定超出模型能力的档位，边界直接返回 HTTP 400（或在 CLI 中立即报参数校验错误）。

### 仅在前缀缓存面临失效时提示压缩

只有当前开启的主会话上下文已包含前序模型请求或保留轮次、下次请求会导致缓存前缀分叉时，修改思考档位才涉及缓存失效。

尚未发出过主会话模型请求的零轮 Session 修改 `thinking_level` 会立即生效，不弹出压缩警告。

刚完成压缩或关闭式模型切换、新上下文尚未发出任何请求时，或者收敛后的有效档位未发生变化时，同样直接生效。

思考能力为空（`[]`）的模型永远不会触发思考档位切换压缩提示。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 目录、项目配置与 API 的能力表达

#### 内置模型目录与协议基线

内置模型目录中的每个预设条目均按标准顺序（`none`、`low`、`medium`、`high`、`xhigh`、`max`）显式声明 `thinkingLevels` 子集，仅列出在该预设所路由客户端上具有独立线端语义的档位，确保已知模型保持完整支持，同时不在未知中转站上做猜测。

除目录预设外，模型层按执行宿主解析后的有效 MMSP 客户端类型与有效端点（综合模型行、`[providers.<id>]` 分组、会话级 `baseUrl` 覆盖，以及 `CLIENT_TYPE` 或各供应商 `*_BASE_URL` 等宿主环境变量得出）定义两项客户端级属性：

1. **客户端线端上限**：所路由 MMSP 客户端针对该模型模态在线上实际能够发送的档位集合。非对话客户端（图像、向量、语音、转写、网页工具）、官方客户端承载的非对话模态（如 `google-official` 上的 TTS 或向量模型），以及当前 MMSP 适配器不发送 `thinking_level` 的通用 Chat Completions 客户端，其线端上限均为空（`[]`）。任何存储的 `thinking_levels` 都会与该上限求交集，确保模型行绝不暴露适配器会在线上丢弃的无效档位。

2. **保守协议基线**（仅在模型行省略 `thinking_levels` 时按严格优先级生效）：

   - **命中模板的 `openai-chat-vllm-adapter`**：按适配器命中的聊天模板配置解析能力（例如纯布尔 `enable_thinking` 模板暴露 `["none", "medium"]`，支持分级 `reasoning_effort` 的模板暴露对应离散档位），不受自建 `base_url` 影响；未命中内置模板的自定义模型 ID 回落至 `[]`（按需显式开启）。

   - **指向官方默认端点的官方直连客户端**（`openai-official`、`anthropic-official`、`google-official`、`zai-official`、`moonshot-official`、`deepseek-official`、`minimax-official`）：当有效端点为供应商的规范官方端点（无自定义 `base_url` 或环境变量端点覆盖，或显式填写的 URL 等于供应商官方默认地址）时，对话模型继承该客户端的安全基线档位（支持分级强度时为 `["low", "medium", "high"]`，范围更窄时取其可表达子集，除非显式声明否则绝不假定 `"xhigh"` 或 `"max"`）；非对话模态解析为 `[]`。若路由至任意自定义 `base_url` 或代理端点，未收录行均默认返回 `[]`（按需显式开启）。

   - **通用/代理协议客户端与其余所有路由**（`openai-chat`、`openai-responses`、`ant-messages`、`google-genai`、`mmsp`、所有非对话客户端以及未命中模板的 `openai-chat-vllm-adapter` 模型 ID）：在模型行省略 `thinking_levels` 时默认返回 `[]`（按需显式开启）。经由这些客户端路由的内置目录预设均显式声明精确的 `thinkingLevels`，使已知模型保持完整能力，同时不对任意第三方中转站做猜测。

由于线端上限与协议基线集中维护于模型层，日后更新官方客户端的线端支持无需改动 `.project_config.toml` 结构或核心引擎，而任意第三方中转站始终保持按需显式开启。

内置目录条目为每个预设显式声明 `thinkingLevels`（无可调推理强度的模型设为 `[]`，强制推理模型或适配器会将 `"none"` 收敛回正向档位的模型省略 `"none"`，稀疏阶梯模型如 `["low", "high", "max"]` 精确列出自身档位，仅在模型与所路由客户端支持时包含 `"xhigh"` 或 `"max"`）。

#### Project 配置文件

`.project_config.toml` 中的每条 `[[models]]` 记录新增可选的 `thinking_levels` 数组（读写时均去重并归一化为标准顺序）。

初始化 Project、从目录添加模型或恢复模型默认值时，系统将目录中显式声明的 `thinking_levels` 写入配置，而不会为自定义行将推导出的协议基线固化落盘。

对于自定义模型或既有 `[[models]]` 条目，磁盘上的 `thinking_levels` 保持可选：

- 当 `[[models]]` 条目显式包含 `thinking_levels` 时，以该存储声明为准（受所路由客户端的线端上限约束），包括 `[]`。

- 当模型行省略 `thinking_levels` 时，宿主层按上述保守协议基线推导有效能力（命中的 vLLM 模板，否则官方默认端点上的供应商基线，否则通用/代理客户端与自定义 `base_url` 中转站上的 `[]`），不擅自改写 `.project_config.toml`。

- 修改凭据、单价或供应商分组的 `base_url` 等局部模型更新会完整保留已存储的 `thinking_levels`，不会静默改写；模型设置明确区分**显式设置** `thinking_levels`（含 `[]`）、**恢复目录预设默认值**（存在匹配预设时）与**清空回协议基线继承**（在磁盘上省略 `thinking_levels`，使其按协议基线解析而不会复活目录档位）。

#### 核心引擎的厂商中立边界

在思考档位解析与调度上，核心引擎不引入内置模型目录表，也不检查模型 ID、供应商 ID、网关域名或 `base_url`。

核心组装逻辑仅从当前模型的 Project 配置条目读取 `thinking_levels`，磁盘省略时接收宿主层传入的协议基线，并与宿主层传入的客户端线端上限求交集。

核心引擎内的全部档位收敛与线端省略逻辑，仅依赖这一解析后的能力数组。

#### 服务端 HTTP 模型元数据

服务端 HTTP 接口返回的模型元数据在每个模型条目上暴露两个解析字段：

- `thinkingLevels`：该模型当前生效的标准顺序可选思考档位列表。

- `supportsThinkingOff`：当且仅当 `thinkingLevels` 包含 `"none"` 时为 `true`。

模型设置载荷同时提供可选的 `configuredThinkingLevels`，便于设置表单区分模型条目中显式存储的 `thinking_levels` 与继承而来的协议基线。

### 空能力、未设置与显式 `"none"` 的语义边界

系统在配置、运行态与 MMSP `UniConfig` 转换中严格区分空能力（`[]`）、省略 `thinking_level` 与显式 `"none"`：

- **空能力（`[]`）**：当前模型的有效 `thinkingLevels` 为 `[]`。

  LLM 请求构造器同时省略 `UniConfig.thinking_level` 与 `UniConfig.thinking_summary`（即系统可控的全部 `UniConfig` 思考字段），确保非推理模型与严格第三方中转站（例如会将仅带摘要标志的请求转为自适应思考的 `ant-messages`）绝不会收到系统发出的合成思考块或推理参数。官方 MMSP 客户端脱离 `UniConfig` 始终附带的供应商内部字段不在本契约范围内。

- **未设置（`undefined`）**：Session、Agent 的 `system_config.yaml` 与 Project `[default_chat]` 均未指定档位，或胜出偏好按 `thinkingLevels` 收敛后得到 `undefined`。

  LLM 请求构造器省略 `UniConfig.thinking_level`（避免注入合成的 `"medium"` 回退档位），并仅在 `thinkingLevels` 至少包含一个正向推理档位（或无能力元数据的底层 Core SDK 直接调用中 `supported` 为 `undefined`）时设置 `UniConfig.thinking_summary = true`。若 `thinkingLevels` 不含正向档位（如 `[]` 或 `["none"]`），则一并省略 `UniConfig.thinking_summary`，避免仅带摘要的请求在 `ant-messages` 等适配器上意外开启思考。

- **显式 `"none"`**：在 `supportsThinkingOff` 为 `true` 的模型上解析结果为 `"none"`。

  LLM 请求构造器将 `"none"` 映射为 MMSP `UniConfig` 中的 `ThinkingLevel.NONE` 并省略 `UniConfig.thinking_summary`，由适配器在线上关闭或最小化扩展思考（例如 Anthropic `disabled`、Gemini `MINIMAL`、OpenAI Responses `effort: "none"` 或 vLLM `{ enable_thinking: false }`）。

在 Agent 运行时设置表单中清空思考档位会向 `PUT /api/projects/:projectId/agents/:agentId/config` 发送 `config.model.thinkingLevel: null`，从 `system_config.yaml` 删除 `thinking_level`；增量更新省略 `config.model.thinkingLevel` 时则保留原有存储值。

新建 Agent 初始化时不再写入 `model.thinking_level`；执行**更新内核**会清理仍匹配历史默认种子的未编辑 `runtime` 标签页，同时完整保留用户手改过的 Agent 配置。

Project `[default_chat].thinking_level` 与 `run_subagent` 工具的可选思考参数同样允许传入 `"none"`；`run_subagent` 在整个上下文内保持完整的静态 `ThinkingLevelName` 枚举 Schema，确保切换模型或固定档位绝不改变提示词缓存中的工具前缀（存量 Agent 在未手改 `tools` 标签页时通过**更新内核**获取扩充后的工具 Schema）。

依赖 Project 配置的辅助请求与探测请求（如模型连通性测试、使用已保存或草稿连接参数的视觉探测、标题生成与图像描述）同样通过被调用模型的有效 `thinkingLevels` 解析并收敛思考档位（能力为 `[]` 时同时省略 `thinking_level` 与 `thinking_summary`），不得作为无元数据 SDK 调用绕过能力解析。

### AMSP 记录稳定性

除非某项事实无法通过既有记录表达，否则持久化 Trace 文件、内部会话记录与 `/api/amsp/v1` 事件流保持稳定的封闭记录词汇表。

在配置与会话参数中放开 `"none"` 仅涉及配置文件与 HTTP API 参数结构，Trace 记录与 [AMSP 事件](./PRFC-0018-amsp.zh.md#amsp)不新增任何记录类型、负载字段或枚举值：

- Trace 与内部会话记录中的 `ThinkingLevelName` 本就包含 `"none"`，`request_begin.thinking_level` 本就是可选字段。

- 在每次 LLM 请求尝试（含重试与压缩请求）发起前，`request_begin` 记录传入 MMSP `UniConfig.thinking_level` 的归一化 `ThinkingLevelName`（含 `"none"`）；当 `UniConfig.thinking_level` 省略时，`request_begin` 同样省略 `thinking_level`，读取方继续将缺省视作“未设置或早于该字段的历史记录”，`/api/amsp/v1` 的事件映射也保持不变。

- 模型能力列表、Session 固定值与 Agent 默认配置不新增专用 Trace 或 AMSP 字段（`run_subagent` 的调用参数照常记录在常规 `tool_call` 负载中）。

### 确定性收敛规则与显式 HTTP `400` 校验

#### 已配置与继承档位的收敛规则

针对单次解析胜出的 `requested` 偏好档位（`ThinkingLevelName | undefined`）与目标模型的 `supported` 能力列表（`readonly ThinkingLevelName[] | undefined`），收敛规则定义如下：

- 若 `supported` 为 `undefined`（例如未附带能力元数据的底层 Core SDK 直接调用），原样返回 `requested`，并保持现有 `UniConfig.thinking_summary` 行为不变。

- 若 `requested` 为 `undefined` 或 `supported` 为空数组 `[]`，返回 `undefined`，使 `thinking_level` 不写入 `UniConfig`。

- **当 `requested === "none"` 时**：若 `supported` 包含 `"none"` 则返回 `"none"`；否则返回 `undefined`，绝不强行开启正向思考档位。

- **当 `requested` 为正向档位**（`low`、`medium`、`high`、`xhigh`、`max`）时：仅按标准序位（`low` = 0、`medium` = 1、`high` = 2、`xhigh` = 3、`max` = 4）检查 `supported` 中的正向档位：

  - 若 `requested` 已在 `supported` 中，原样返回 `requested`。

  - 否则，选取 `supported` 中序位距离 `|index(candidate) - index(requested)|` 最小的正向档位；若距离相等则向更高档位取整（例如 `"medium"` 在 `["low", "high", "max"]` 上收敛为 `"high"`，而 `"xhigh"` 在 `["low", "medium", "high"]` 上收敛为 `"high"`）。

- **当 `supported` 不含任何正向档位**（如仅含 `["none"]`）时，正向 `requested` 返回 `undefined`，绝不收敛为 `"none"`。

#### 适用收敛规则的场景

- **单遍偏好解析**：对受管 Session 的每次主轮次与压缩请求（含重试以及存储固定值早于能力变更的恢复会话；辅助请求与探测请求按上文规则收敛其显式请求的档位），系统按 `Session 固定值 -> Agent model.thinking_level -> Project [default_chat].thinking_level` 选取至多一个已配置偏好（若 Session 处于显式抑制状态，则不读取低优先级回退），并对照当前模型的 `thinkingLevels` 执行一次收敛。

  这一唯一权威结果直接传给 `request_begin` 与 LLM 请求构造器，请求构造器内部不再执行二次 `defaultThinkingLevel` 回退；若收敛返回 `undefined`，直接省略 `UniConfig.thinking_level` 且不回退读取更低优先级的 Agent 或 Project 默认值，三处均未设置时保持 `undefined`。

- **会话内切换模型**：在 `POST /api/sessions/:sessionId/switch-model` 执行期间，旧模型发出的任何摘要压缩请求仍保持旧模型及其原有有效思考档位，避免击穿旧模型的前缀缓存。

  仅当模型切换正式提交到目标模型时，Session 才将既有的非空固定值按目标模型的 `thinkingLevels` 收敛：若收敛得到合法档位则同步更新固定值；若收敛结果为 `undefined`，则将 Session 固定值清空回目标模型上的未固定默认继承态（后续请求按目标模型的 Agent 或 Project 默认值并经 `thinkingLevels` 收敛，若均未配置则保持未设置）；若切换失败或中断，原模型与原固定值保持不变。

- **子会话派生**：`run_subagent` 先取显式传入的 `thinking_level` 参数（未传时取父会话当前生效档位），再按子模型的 `thinkingLevels` 收敛；若收敛结果为 `undefined`，创建子会话时将其置为显式抑制状态（在 AMSP 之外的持久化会话元数据中与普通未固定继承态区分），使子会话抑制自身的子 Agent 与 Project 回退并省略 `UniConfig.thinking_level`，即使后续模型能力扩展、子会话恢复时也保持该抑制状态。

  不在 `ThinkingLevelName` 内的非法字符串仍按工具参数校验错误拒绝。

- **CLI 隐式继承**：当 CLI 在未传显式 `--thinking` 参数的情况下启动新会话并继承调用方会话的思考档位时，该继承偏好按目标模型的 `thinkingLevels` 收敛，而不是被视作无效的显式固定值；若收敛结果为 `undefined`，新会话省略 `thinkingLevel` 并回落到目标模型上的未固定默认继承态。

#### 适用显式 HTTP `400` 校验的场景

- **修改会话接口**：向 `PATCH /api/sessions/:sessionId` 传入 `thinkingLevel: null` 会清空会话固定值（或抑制状态）并恢复默认继承；传入当前模型 `thinkingLevels` 之外的档位则返回 HTTP `400` `invalid_thinking_level` 并列出可用档位。

- **创建会话接口**：向 `POST /api/projects/:projectId/agents/:agentId/sessions` 显式传入超出目标模型 `thinkingLevels` 的 `thinkingLevel` 时，在创建会话前返回 HTTP `400` `invalid_thinking_level`；省略 `thinkingLevel` 则保持新建 Session 未固定档位。

- **CLI 参数与命令**：显式 `--thinking` 参数（新建会话前在创建接口校验，恢复或指向既有会话时通过 `PATCH /api/sessions/:sessionId` 校验）与 `/thinking` 命令对照目标模型的 `thinkingLevels` 校验（`/thinking default` 或 `/thinking unset` 用于清空会话固定值），不兼容时立即报错并列出合法选项。

#### 上游 HTTP `400` 与 `422` 拒绝（快速失败）

当已配置或显式开启思考能力的端点仍在运行时以 HTTP `400` 或 `422` 拒绝思考参数时，系统不引入思考专属重试、参数剥离、隐藏探测请求，也不静默改写 `.project_config.toml`。

既有的无关拒绝处理路径（如 `image_rejected` 或上下文超限交接）保持不变，绝不解析供应商报错措辞；其余情况直接快速失败并原样透传上游报错。

用户可在模型设置中直接编辑 `thinking_levels` 显式解决端点兼容性问题（例如设为 `[]` 以在线上省略 `thinking_level` 与 `thinking_summary`，或移除不被支持的档位）。

### Web 输入框、草稿作用域与零轮压缩守卫

#### 草稿输入框作用域

在 Web 草稿输入框中选择思考档位仅更新本地草稿状态（并提供回到未固定配置默认值的选项），不再调用 `PUT /api/projects/:projectId/agents/:agentId/config` 改写 Agent 配置。

若用户在选定草稿档位后切换草稿模型，该草稿选择按新模型的 `thinkingLevels` 收敛（收敛为 `undefined` 时回到新模型上的未固定默认继承态）。

若用户未在草稿中手动选过档位，输入框在 Agent 或 Project `[default_chat]` 配有默认值时展示收敛后的默认值，均未配置时展示未设置默认态。

发送首条消息创建 Session 时，非空的手动草稿选择作为初始 `thinkingLevel` 固定值提交；否则省略 `thinkingLevel`。

#### 活跃会话选择器与非推理模型展示

活跃会话的思考选择器渲染当前模型的 `thinkingLevels`，并在存在会话固定值时提供回到未固定默认值的显式选项。

当 `thinkingLevels` 为空（`[]`）时，输入框隐藏或禁用档位选择并给出平实说明，且绝不触发压缩确认；若恢复后的会话在模型能力被改为 `[]` 后仍残存旧的会话固定值，界面保留显式清空该旧固定值回未固定态的操作，并立即生效而不弹出压缩提示。

#### 消除零轮上下文上的误导性压缩提示

Web App 与 CLI `/thinking` 均检查当前开启的主会话上下文是否已包含前缀缓存会受影响的前序请求或保留历史：

- 尚未发出任何主会话模型请求的全新 Session 没有上游前缀缓存与可压缩历史。

- 刚完成压缩或关闭式模型切换、新上下文尚未发出任何模型请求时，同样没有未压缩轮次（而经无损模型切换保留了前序轮次的开启上下文仍持有历史）。

在这类无历史上下文中，或当收敛后的有效思考档位未发生变化时，修改 `thinking_level` 直接生效，既不弹出压缩确认框，也不打印 `/compact` 提示。

## Invariants
[invariants]: #invariants

### 核心思考调度保持厂商中立

> 无论模型定义或网关协议如何演进，核心引擎只依据已解析的偏好与声明式的[思考能力](./PRFC-0040-model-thinking-capabilities.zh.md#guide-level-explanation)解析并调度每次受管请求的思考参数，绝不检查模型标识符、供应商名称或网关主机地址。

这条性质守住了模型知识与思考档位执行之间的边界。

内置目录预设与协议基线属于模型目录与 Project 配置层，核心思考解析只读取已解析的偏好与模型条目上解析完成的能力列表（无能力元数据的底层 Core SDK 直接调用按原样透传）。

打破这条约束会迫使后续每个新模型家族或网关推理特例都去修改核心执行逻辑。

### 暴露的思考档位受限于模型能力

> 无论受管 Session 通过交互选择器、命令行还是会话固定接口操作模型，可选项都绝不超出该模型的[思考能力](./PRFC-0040-model-thinking-capabilities.zh.md#guide-level-explanation)，已配置或继承而来的偏好在进入 `UniConfig` 前必然收敛至该集合之内或省略 `thinking_level`，且能力为空（`[]`）的模型同时省略 `UniConfig.thinking_level` 与 `UniConfig.thinking_summary`。

提供当前模型或协议客户端拒绝的档位，会把常规选择变成 HTTP 400 错误或静默空操作；在空能力中转路由上继续发送 `thinking_summary`，还可能触发非预期的合成思考块。

未配置档位的 Session 省略 `UniConfig.thinking_level`，空能力模型同时省略 `UniConfig.thinking_level` 与 `UniConfig.thinking_summary`，超限的显式指定在边界快速报错，已配置或继承偏好则按确定性规则收敛或在无兼容档位时省略参数。

打破这条约束会让静默失效的控件、非推理中转站上的合成思考块、意外的推理降档与可避免的网关报错重新出现。

### 模型思考能力不新增 AMSP 记录

> 无论[思考能力](./PRFC-0040-model-thinking-capabilities.zh.md#guide-level-explanation)及[支持关闭思考](./PRFC-0040-model-thinking-capabilities.zh.md#guide-level-explanation)如何配置或收敛，Trace 记录与 [AMSP 事件词汇表](./PRFC-0018-amsp.zh.md#amsp)都不增加任何新记录类型、负载字段或枚举值。

所有 Trace 回放器与 AMSP 事件流消费方都依赖稳定的消息词汇表。

Trace 与内部会话记录中的 `request_begin` 已能保存传给 LLM 客户端的归一化 `thinking_level` 并在未设置时省略该字段，模型能力元数据留在配置文件与 HTTP 接口响应中，AMSP 的 `ErrorCode` 与事件结构保持完全不变。

打破这条约束会把事件日志之外的配置元数据强加给所有回放与流式消费方。

## Drawbacks
[drawbacks]: #drawbacks

后续在内置目录中新增或更新推理模型时，除价格、上下文窗口与视觉支持外，还需一并核对支持的思考档位。

通用/代理协议客户端（`openai-chat`、`openai-responses`、`ant-messages`、`google-genai`、`mmsp`）上的未收录自定义模型，以及指向自定义 `base_url` 的官方客户端模型均默认返回 `[]`，因此希望在这些中转路由上使用推理控件的所有者需在模型设置中显式声明支持的 `thinking_levels`（未收录的官方默认端点若支持 `xhigh` 或 `max` 也需显式声明）。

若手动配置或显式开启的端点在运行时拒绝某个思考参数，系统不增加思考专属重试，而是直接透传错误直至用户更新 `thinking_levels`。

草稿选择与 Agent 设置解耦后，修改了以往在草稿输入框切换档位会顺带保存新 Agent 默认值的行为。

既有的 `.project_config.toml` 早于 `thinking_levels`，若直接套用按需开启的 `[]` 默认值，原本会思考的模型会静默失去思考。

因此服务端读取时做一次性回填，让这些行保持原有行为：仍走目录路由的内置预设写入目录声明的档位；未收录或被改到其他端点的行，若其客户端以往会发送思考档位，则写入以往提供的档位（通用对话客户端为全部五个正向档位，指向自定义 `base_url` 的官方客户端为该客户端自身的档位集合）；`openai-chat` 与非对话行保持 `[]`。

回填后文件带上标记，之后新增或清空的行保持按需开启的默认值；代价是以往会拒绝 `xhigh` 或 `max` 的中转站仍会拒绝，直到所有者收窄 `thinking_levels`。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **未配置时保持未设置，而非凭空回落到 `"medium"`**：在 Agent 与 Project `[default_chat]` 均未设置档位时强行注入 `"medium"`，会覆盖适配器与服务商的默认行为；若再优先向下收敛，还会把 `["low", "high", "max"]` 模型（如 `DeepSeek-V4.1`、`GLM-5.3`、`Kimi-K3`）静默压低到 `"low"`。

  让未配置 Session 保持 `undefined` 可省略 `UniConfig.thinking_level`；而对显式继承的 `"medium"` 采用最近邻正向收敛并在等距时向高档取整，会将其落到 `"high"` 而非最低推理档位。

- **通用/中转路由默认 `[]`（按需显式开启）加目录显式声明**：若在未收录的通用/代理客户端（`openai-responses`、`ant-messages`、`google-genai`、`mmsp`）或自定义 `base_url` 中转站上猜测 `["low", "medium", "high"]`，非推理模型与严格代理会在首轮即返回 HTTP 400 或 422，尤其是 `thinking_summary` 触发合成思考块时更易失败。

  将未收录的通用/中转路由默认设为 `[]`（并同时省略 `UniConfig.thinking_level` 与 `UniConfig.thinking_summary`）可确保任意中转站开箱安全；内置目录预设的显式 `thinkingLevels`、命中的 vLLM 模板以及官方默认端点的供应商基线则保留已知模型的完整支持，且不猜测 `"xhigh"` 或 `"max"`。

- **拒绝运行时 HTTP 400 自动重试（效仿 `image_rejected`）**：不同于图片输入（绝大多数轮次都能成功，仅偶发附件被拒），不兼容的供应商或中转站会在每个新会话中确定性地拒绝 `thinking_level`。

  静默重试不仅增加延迟、让失败请求翻倍，还会为了一个静态模型配置错误引入临时的 AMSP `ErrorCode` 与 Trace 回放抑制状态。快速失败并原样透传上游报错，能让用户在模型设置中一次性修正 `thinking_levels`。

- **拒绝后台能力探测与自动落盘发现的档位**：尽管 HTTP 400 拒绝通常不计费，但探测哪些档位被接受会在未经用户同意的情况下发出计费的 `200 OK` 请求并消耗限流配额，而静默改写 `.project_config.toml` 会在磁盘上制造不透明的副作用。

  能力发现更适合通过免费的只读供应商元数据端点（如 OpenRouter `/models` 的 `supported_parameters`）或在模型设置中由用户显式触发的“测试模型”操作完成。

- **收敛继承档位并对显式越界快速报错**：若在 `POST /api/sessions/:sessionId/switch-model` 或 `run_subagent` 中因所继承的档位不在目标模型支持的集合中而直接报错，日常跨模型切换就会中断。

  对继承档位做收敛保证了切换与子会话顺畅衔接，而在直接 `PATCH`、创建会话或 `/thinking` 时返回 HTTP 400 能第一时间拦截显式笔误。

- **仅在 MMSP 内部静默收敛**：通用 Responses 与 Messages 客户端面向 OpenRouter、ModelScope 与自建代理上的任意第三方模型 ID。

  MMSP 无法得知上游模型是否接受 `xhigh`、`none` 或任意思考参数，且 Web App 与 CLI 在发请求前本就需要能力列表来渲染菜单。

- **保留草稿输入框直写 Agent 配置**：把草稿选择写进 `system_config.yaml` 会污染跨模型共享的 Agent 状态；将永久默认值留在 Agent 设置与 `[default_chat]` 中，与模型选择和审批模式的作用域规则一致。

- **维持现状**：Responses 网关与中转站继续因不支持的档位或合成思考块返回 HTTP 400 或 422，不发思考参数的路由继续弹出无效压缩提示，混合模型依然无法关闭扩展思考。

## Prior art
[prior-art]: #prior-art

模型层的快速模式协议检测已在发起网络请求前按解析后的 MMSP 客户端类型推导协议支持。

`.project_config.toml` 中的 `context_window` 与 `vision` 字段确立了将模型特性从内置目录写入 Project 配置、使核心引擎保持厂商中立的分层模式。

`pi`、Cursor、Zed Assistant 与 OpenRouter Playground 等多供应商编程工具同样将未知自定义模型默认视作非推理（按需显式开启）、按模型能力裁剪推理控件、在未固定时保持未设置状态，并对无效上游参数快速失败。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- 在模型设置页中，`thinking_levels` 应直接展示在模型行上，还是收纳进高级配置区域？

- 当 `thinkingLevels` 为 `[]` 时，输入框应彻底隐藏思考控件，还是显示附带平实原因说明的禁用控件？

## Future possibilities
[future-possibilities]: #future-possibilities

模型条目声明思考能力后，采用整数 Token 预算的服务商可将离散档位映射为可选的数值预算预设，而无需改动核心引擎契约。

读取免费的只读供应商元数据端点（如 OpenRouter `/models` 的 `supported_parameters` 或 vLLM `/models`）可在添加自定义模型时自动预填 `thinking_levels`；模型设置也可提供由用户显式触发的“测试模型”操作来验证自定义中转站，而无需在后台静默探测。

---

## Changes

### v1.0.0

- 初始版本。
