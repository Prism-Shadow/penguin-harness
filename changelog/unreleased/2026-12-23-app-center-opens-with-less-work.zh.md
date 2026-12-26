# 打开应用中心的开销更小

- **Date:** 2026-12-23
- **Type:** perf
- **Scope:** `library/workbench`

[English](2026-12-23-app-center-opens-with-less-work.md)

打开应用中心时，收起的分组不再测量页面，最慢的一帧因此少了约 14 毫秒。最近使用一行的卡片都放得下时，只画一次，不再画两次。
