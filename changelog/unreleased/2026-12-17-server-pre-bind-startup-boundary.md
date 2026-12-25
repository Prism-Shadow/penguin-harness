# Bind server listener and root lock before loading application

- **Date:** 2026-12-17
- **Type:** refactor
- **Scope:** `server`, `core`, `cli`
- **PR:** [#2239](https://github.com/Prism-Shadow/penguin-harness/pull/2239)

[Chinese](2026-12-17-server-pre-bind-startup-boundary.zh.md)

Moved data-root locking, HTTP listener binding, and early signal handling ahead of dynamically importing the server's application, plugin, and HMR graph.

## Details

- Completed Node floor checks, `.env` loading, root locking, listener binding, and `SIGINT`/`SIGTERM` registration before booting the app; early signals or initial import failures close the listener and release ownership.
- Added `@prismshadow/penguin-core/runtime-env` for shared port, Node floor, and data-root helpers consumed by server startup and the CLI.
- Added a build-time startup boundary check blocking static post-bind imports from pre-bind server entry chunks.
