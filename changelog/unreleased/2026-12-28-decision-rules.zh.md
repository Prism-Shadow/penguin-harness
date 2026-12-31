# 为编程 Agent 写明设计原则

- **Date:** 2026-12-28
- **Type:** process
- **Scope:** `.agents/skills`
- **PR:** [#2579](https://github.com/Prism-Shadow/penguin-harness/pull/2579)

[English](2026-12-28-decision-rules.md)

Skill `penguin-harness-dev` 新增两份参考文件，供参与本仓库开发的编程 Agent 使用：

- `reference/principles.md`：做取舍时依据的 12 条原则，每条写明两难时选哪一边，并附一个反例。25 个组件各写一条最起决定作用的规则、绝不能发生的事，以及用来检查的测试；还没有人测量的，照实标明。
- `reference/scenarios.md`：衡量改动用的五个场景，以及从一个新想法到保留、修改或放弃的步骤。

`SKILL.md` 写明什么时候自己决定，什么时候要问负责人。
