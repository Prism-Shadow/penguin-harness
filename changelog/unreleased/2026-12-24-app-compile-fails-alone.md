# One app that can't be compiled no longer holds up the others

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `library/workbench`, `server`

[中文版](2026-12-24-app-compile-fails-alone.zh.md)

When the compiler stopped in the middle of an app, every app waiting behind it failed too, and one that never finished compiling held up the others for good. Now only the app it happened to fails, with a message and Reload, and the others are compiled.

## Details

- An app is given up after five minutes. A first compile stays far below that, also on a busy machine.
