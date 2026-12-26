# 按错峰时区整点与标签页切回刷新模型价格

- **Date:** 2026-12-27
- **Type:** fix
- **Scope:** `library/model`, `web`
- **PR:** [#2550](https://github.com/Prism-Shadow/penguin-harness/pull/2550)

[English](2026-12-27-models-off-peak-refresh.md)

将 `library/model/src/web/models/models-page.tsx` 中模型页的错峰价格刷新定时器对齐至各生效规则自身的固定 `utcOffsetMinutes`，并统一卡片价格、折扣角标与价格排序共用的时间戳。

## 细节

- 按当前已加载行的 `row.offPeak` 或内置目录 `offPeakDiscount` 中的 `utcOffsetMinutes` 计算下一次整点唤醒时刻（`nextScheduleHourMs`），不再按浏览器本地整点定时，使非整点时区客户端（如 `UTC+05:30` 在本地 `06:30` 跨越北京时间 `09:00`）以及非整点偏移同步规则（如 `UTC+05:45`、`UTC-03:30`）按时刷新；当页面无错峰模型时不挂载定时器与事件监听。
- 将 `useHourTick` 的递增计数器改为单一共享毫秒时间戳，同时传入 `sortModelGroups` 与 `ModelCard` 的 `discountedPrice`，避免筛选或重排时卡片价格、折扣角标与价格排序读取不同时刻。
- 在页面可见的 `visibilitychange` 与 `window` `focus` 事件上按当前墙钟重新设定下一次边界倒计时，并在后台挂起期间跨过错峰边界时同步推进共享时间戳。
