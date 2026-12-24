# 为 Linux x64 打包 Node.js

- **Date:** 2026-12-18
- **Type:** process
- **Scope:** `scripts`, `runtime`

[English](2026-12-18-runtime-plugin.md)

`library/runtime/node/scripts/pack.mjs` 将指定的 Node.js 可执行文件（24 或更高版本）、许可证和包元数据打成归档，并将 SHA-512 摘要写入 `runtime.json`，供发布工具组装清单。

运行时不负责安装 Harness。修改安装器不再需要重新打包 Node.js。
