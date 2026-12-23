# 滚动对话列表时，文件夹里的对话不再晚出现

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `packages/web`, `packages/kit`, `library/session`

[English](2026-12-24-folders-in-view-at-once.md)

以前在桌面应用忙碌时滚动对话列表，刚进入视野的文件夹可能会短暂缺少对话，有时连文件夹名称也看不到。现在文件夹一出现，名称和对话就都在。滚动长列表时，应用每一帧的计算量也更少了。
