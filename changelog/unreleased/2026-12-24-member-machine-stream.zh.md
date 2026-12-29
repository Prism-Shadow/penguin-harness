# 成员的成本中心里不再出现机器的报错

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519), [#2481](https://github.com/Prism-Shadow/penguin-harness/pull/2481)

[English](2026-12-24-member-machine-stream.md)

只有管理员可以读取机器的事件流，但 Web App 对所有人都会请求它，每次被拒都会在该成员的成本中心里记一条错误。现在只为管理员请求；应用得知角色变化后，会随之开始或停止。
