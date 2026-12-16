# 安装工作台时保留随包提供的图片和音乐

- **Date:** 2026-12-16
- **Type:** fix
- **Scope:** `core`, `library/workbench`
- **PR:** [#2274](https://github.com/Prism-Shadow/penguin-harness/pull/2274)

[English](2026-12-16-workbench-media.md)

把插件装到 Agent 上时，每个工作台 `ui/` 目录里的图片、音频等二进制文件会一并复制。服务端以 `audio/mpeg` 提供 MP3 文件。更新时会替换内容有变化的素材，移除新版不再提供的素材。插件源码预览仍只显示文本。

如果旧版安装的应用缺少图片或声音，请升级 PenguinHarness 后在原 Agent 上重装应用。重装保留存档，会覆盖你对插件自带文件的本地修改。
