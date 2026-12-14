# 成本中心：工具请求自带概览，工具名可读

- **Date:** 2026-12-11
- **Type:** feature
- **Scope:** `web`
- **PR:** [#2171](https://github.com/Prism-Shadow/penguin-harness/pull/2171)

[English](2026-12-11-cost-center-tool-requests.md)

汇总卡片不再显示「其中工具请求」一行；图表下方的「工具请求」一栏改为以自己的概览开头，每种工具以名称而非操作 id 显示。

## 细节

- 概览给出所选区间内工具请求的合计：次数与成本；有未计价的行时，概览的成本同样标星号。其下照旧按 `purpose` 每种一行，成本高者在前。
- 汇总卡片的请求数与成本仍包含工具请求，只是不再单列。
- multimodal-tools 的每个操作都有中英文名称，与设置页一致：文本生成、图片理解、网页搜索、读取网页、图像生成、视频生成、语音合成、语音识别、润色语音输入、朗读回复（`s2t` → 语音识别 / Speech recognition）。应用不认识的 `purpose` 显示其操作 id，行的悬停提示保留原始 `purpose`。
- ui-gallery 的成本中心演示数据新增一行语音识别。
