# 服务器在一个进程内对插件接口只检查一次

- **Date:** 2026-12-30
- **Type:** refactor
- **Scope:** `library/plugin`, `library/http`
- **PR:** [#2600](https://github.com/Prism-Shadow/penguin-harness/pull/2600)

[English](2026-12-30-interface-check-once.md)

以前每次启动或重新加载 App，都会用 TypeScript 编译器把每个插件的接口与平台接口比较一遍，即使两边都没有变化。现在插件加载器会在进程存续期间记住编译器已接受的比较。接口有变化时会重新比较，不匹配的接口每次都会比较。
