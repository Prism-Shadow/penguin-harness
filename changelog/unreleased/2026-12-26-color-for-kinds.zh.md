# 用颜色区分不同的东西，开关改为蓝色

- **Date:** 2026-12-26
- **Type:** feature
- **Scope:** `kit`, `web`, `kit-site`, `agent-development`, `ui-rules`

[English](2026-12-26-color-for-kinds.md)

Web App 里不同种类的东西现在有不同的颜色。Agent 页面上，每台远程机器有自己的颜色，在应用中心和机器管理里也一样。Agent 详情页的各行、模型库里的各类模型和 Agent 的技能有了彩色图标，使用中的模型用蓝色标出。应用中心里，有更新用蓝色标签，等你处理的用黄色标签。成本中心里，一个模型或 Agent 每次都是同一种颜色，Agent 用它企鹅的颜色；只有两个会重色时，第二个换一种。

开关、复选框、单选框、滑块和进度条开着时是蓝色。如果你在设置里选了强调色，或用了自带颜色的主题，它们就用那种颜色。主要按钮仍是黑色。

## 细节

- `Badge`、`AvatarFallback`、`IconTile`、`ItemMedia`、`EntityCardMedia`、`EmptyMedia` 和 `Progress` 可以设 `color`：`blue`、`orange`、`teal`、`violet`、`olive`、`pink` 或 `green`。图表和 `UsageBar` 也接受这些名称。
- `kindColorOf(id)` 给一样东西定颜色，`kindColorsOf(ids)` 给最多四样东西各定一种，`agentColorOf(id)` 给出 Agent 企鹅的颜色。
- `--control-on` 是控件开着时的颜色。
- 给编写应用的 Agent 的指南说明了页面何时使用颜色，UI 规则检查也接受这些名称。
