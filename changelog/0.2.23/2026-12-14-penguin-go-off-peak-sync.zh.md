# Penguin Go 的 DeepSeek 模型按平台下发的分时段规则计价

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `server`, `web`, `library/model`, `library/project`, `library/observability`, `library/db`
- **PR:** [#2205](https://github.com/Prism-Shadow/penguin-harness/pull/2205)
- **Issue:** [#2195](https://github.com/Prism-Shadow/penguin-harness/issues/2195)

[English](2026-12-14-penguin-go-off-peak-sync.md)

Penguin Go 的平台目录为 DeepSeek 模型下发分时段规则（北京时间工作日 09:00–12:00 与 14:00–18:00 之外半价）。连接 Penguin Go 与「同步模型」现在把这条规则与平台的牌价、促销一起存进 web.db 的新表 `model_off_peak`，每次同步刷新或清除。存有规则的行按它计价：成本中心、会话成本、Trace 面板与公司模式预算按每次请求实际运行的时段拆分用量，模型库卡片也显示空闲时段的折扣。此前同步写入的牌价只在六位小数内等于目录价，目录的时段规则因此不再生效，每次请求都按高峰价计价。改了价格的保存会连同促销一起清除该行的规则，「恢复默认」清除该分组的规则，直到下一次同步。此前已连接 Penguin Go 的 Project 在 App 启动时一次性补上 DeepSeek 的规则，见[向后兼容](2026-12-14-backward-compatibility.zh.md)。

Penguin Go 的「同步模型」还会点名模型表缺少、而平台目录未列出的内置 Penguin Go 模型（如 Nano Banana 2.1），并指向能补入它们的「同步新增模型」。模型库页头的「同步新增模型」按钮在有待补入的内置模型时一直保留，标题下方的提示区被「忽略」之后也不再消失。

Penguin Go 分组内置的 Gemini 4 Argon 条目改记平台的牌价：缓存命中、输入、输出分别为每百万 Token 0.20、4 和 20 美元（Google 的标准价，首发半价已于 2026-11-30 结束），新建或恢复默认后、首次同步前的 Project 也按 Penguin Go 的实际扣费计价。
