# 本批次的向后兼容

- **Date:** 2026-11-29
- **Type:** process
- **Scope:** `server`
- **PR:** [#1974](https://github.com/Prism-Shadow/penguin-harness/pull/1974)

[English](2026-11-29-backward-compatibility.md)

[rsi-workbench 0.2.1](2026-11-29-rsi-workbench-0-2-1.zh.md) 的兼容处理集中记录在这里。

## 0.2.1 之前写下的 `.seeded` 标记

自 0.2.1 起，自进化工作台的 `.seeded` 标记记下种子集合的版本与写过的全部种子 id（`{ seedsVersion, ids }`），插件后续版本由此可以补写数据目录从未有过的种子。磁盘上有两种旧形式：

- **`{ seededAt, placed, kept }`**：0.2.0 工作台首次加载时写下。凡工作台在 [#1899](https://github.com/Prism-Shadow/penguin-harness/pull/1899) 之后的 harness 构建上加载过的 Agent 都有，主要是在这些构建上新建的每个 Project 的默认 Agent。
- **`{ migratedAt }`**：harness 的升级迁移（`packages/server/src/services/rsi-workbench-migration.ts`）写在移进默认 Agent 工作台数据的 Benchmark 旁边，即每个 0.2.19 或 0.2.20 Project 的默认 Agent。

0.2.1 的处理器（插件中的 `lib/legacy-seeds.ts`）把这两种以及任何不是新形式的标记一律读作**已写入 0.2.0 的种子**：0.2.0 的 19 个 id（示例与 0.2.0 的 18 个内置 Benchmark）都算写过。升级后的 Agent 因此不会再得到其中任何一个（删掉的也一样，`penguinharness-benchmark-biomedical-repeated-measures` 原样保留），但仍会得到后续版本新增的种子。下一次写入种子时，标记改写为新形式。harness 的迁移仍写 `{ migratedAt }`，读法相同。

Agent 上的工作台副本在应用插件卡片上的更新后才升到 0.2.1；在此之前它保留 0.2.0 的处理器，而该处理器只要见到标记就不再写种子。

## 生效范围

所有数据根中工作台副本运行 0.2.1 的 Agent。

## 用户需要做什么

无需操作。

## 何时移除

保留到 1.0。由准备 1.0 的人从 `@penguinharness/rsi-workbench` 删除 `workbenches/benchmark/lib/legacy-seeds.ts` 及其在 `lib/seed-marker.ts` 中的唯一调用和相关测试，并移动 harness 的锁定。此后仍为旧形式的标记不再按「已写入 0.2.0 的种子」读。
