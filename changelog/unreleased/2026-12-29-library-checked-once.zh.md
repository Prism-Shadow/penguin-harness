# 同时到来的多个请求不再各自检查插件库

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2584](https://github.com/Prism-Shadow/penguin-harness/pull/2584)

[English](2026-12-29-library-checked-once.md)

打开页面时，每个需要插件库的请求都会各自检查一遍所有插件文件：十个请求就检查十遍，还要互相等待。现在，检查期间到来的请求会共用下一次检查；插件修改后，仍会在下一次请求时生效。
