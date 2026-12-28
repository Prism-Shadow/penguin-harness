# 首次创建默认 Project 失败后，重试仍保留预设折扣

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `library/project`
- **PR:** [#2571](https://github.com/Prism-Shadow/penguin-harness/pull/2571)

[English](2026-12-28-initial-project-discounts.md)

修复了首次启动时数据库插入失败，重试后默认 Project 有预设模型却没有折扣的问题。已有模型配置及其定价不变。
