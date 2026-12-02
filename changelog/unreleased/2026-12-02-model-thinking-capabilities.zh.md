# 模型思考能力声明与单趟档位夹紧

- **Date:** 2026-12-02
- **Type:** feature
- **Scope:** `core`, `model-catalog`, `server`, `cli`, `web`
- **PR:** [#2035](https://github.com/Prism-Shadow/penguin-harness/pull/2035)
- **Issue:** [#1959](https://github.com/Prism-Shadow/penguin-harness/issues/1959)

[English](2026-12-02-model-thinking-capabilities.md)

实现了按模型声明思考能力、跨会话/智能体/项目三层的单趟档位夹紧，以及 Web 应用、Workbench SDK 与 CLI 按模型能力动态渲染的思考档位选择器（[PRFC-0040](https://github.com/Prism-Shadow/penguin-harness/pull/1980)）。

## 目录与配置

- 为 `.project_config.toml` 的 `[[models]]` 条目、`GET` / `PUT /models` 接口与机器模型同步新增 `thinking_levels`（支持 `"none"`、`"minimal"`、`"low"`、`"medium"`、`"high"`、`"xhigh"`、`"max"`）。
- 为内置模型目录预设补齐 `thinkingLevels`，区分非思考模型（`[]`）、强制思考模型与可关闭思考模型；自定义模型未配置 `thinking_levels` 或覆盖了 `clientType` 时回退至 `protocolThinkingLevels` 协议基线。

## 运行时解析与会话持久化

- 沿 `Session -> Agent -> Project` 取首个已配置的思考偏好，并对当前模型的支持集合执行单趟夹紧（`clampThinkingLevel`）；当 `"none"` 在强制思考模型上夹紧至最低档位或正向档位在非思考模型上夹紧为 `undefined` 时，不再穿透回退到下层配置。
- 在 SQLite 存储、内核轨迹日志与 HTTP/AMSP 负载中分别持久化未固定（`undefined`）、显式关闭思考（`"none"` / `thinkingSuppressed`）与子智能体继承父会话档位（`"inherit"` / `thinkingInherited`）三种状态。
- 带上下文压缩的模型切换推迟至旧模型摘要提交后再重算会话固定档位，保持 `run_subagent` 工具 Schema 静态不变，并在清除构造默认档位时省略请求负载中的 `thinkingLevel`。

## Web、工作台、CLI 与文档

- 将聊天输入框、子智能体面板、智能体设置、项目默认聊天设置、模型能力编辑弹窗、工作台模型选择器（`getChatThinkingOptions`）以及 CLI `/thinking` 与 `--thinking` 绑定至当前模型的支持档位集合。
- 同步更新 `packages/docs/content/` 下的中英双语文档，补充 `thinking_levels`、`"none"` 与单趟夹紧规则说明。
