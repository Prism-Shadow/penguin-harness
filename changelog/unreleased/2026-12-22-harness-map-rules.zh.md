# Harness Map 上的规则：默认值、版本、发布与文档

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `docs`, `library/session`
- **PR:** [#2361](https://github.com/Prism-Shadow/penguin-harness/pull/2361)

[English](2026-12-22-harness-map-rules.md)

Harness Map 新增规则区域，分为五组。

- **要留意的默认值**列出 21 项有实际后果的默认值：对你意味着什么、在哪里改、来自哪个 PR。会花钱、放开权限或丢数据的 8 项排在最前。
- **版本号**说明现有的各种版本号，并给新东西定下一条规则。
- **打包与发布**说明人做什么、流水线自动做什么、哪里会出问题。
- **三种文档**区分给使用者和开发者的、给改代码的 Agent 的、给运行中的 Agent 的。
- **设计原则**共十二条，各写明取舍时选哪一边，以及反例。其中四条对每个组件都适用，直接写在页面上。
- 所有数值在网站构建时从代码读出。新 Session 起始的审批方式改为常量 `DEFAULT_APPROVAL_MODE`，好让地图读到它；取值不变。
