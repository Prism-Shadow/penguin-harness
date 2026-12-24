# 成本中心先给出答案

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `observability`, `setting`

[English](2026-12-25-cost-center-one-answer.md)

成本中心打开后，最上面是一个数字：所选时间花了多少钱。下面是一张图表，再往下按花费从高到低列出明细。设置里的「用量与费用」显示同样的内容。

## 细节

- 模型没有价格时，页面改为显示 Token，不再显示横线，并写明是哪个模型，点链接就能去填价格。以前原因写在页面最底部的脚注里。
- 四张图表合并成一张。两个切换分别决定统计什么（成本、Token 或请求数）和怎样拆分：按 Agent 或按模型，Token 还可以按种类。统计请求数时会同时画出成功率。
- 图表显示时间范围内的每一天，没有用量的日子也在。
- 图表下方按花费排列各个 Agent 或模型，并列出请求数、成功率和 Token。
- 有异常时才显示异常。
- 顶部不再有「累计」：它其实就是所选的时间范围，只是换了个名字。
- `GET /api/projects/:projectId/usage`：`byAgentSeries` 和 `byModelSeries` 的每一项新增 `tokens`、`cost` 和 `hasUncosted`。
