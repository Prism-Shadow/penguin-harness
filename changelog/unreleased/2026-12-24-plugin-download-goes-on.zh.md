# 离开插件页后，插件下载会继续

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2515](https://github.com/Prism-Shadow/penguin-harness/pull/2515), [#2449](https://github.com/Prism-Shadow/penguin-harness/pull/2449), [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519)

[English](2026-12-24-plugin-download-goes-on.md)

以前，一次安装多个插件时换到别的页面，只有正在安装的那个会装完；角落里的面板停住不动，后面的插件不会开始。现在你去别处时下载会继续：面板照常显示进度，也可以在那里取消或重试。下载完成后再回到插件页，面板会显示结果，不会让你重新开始。这只适用于同一个项目：离开插件页后再切换到别的项目，正在安装的插件装完后，下载仍会停止。
