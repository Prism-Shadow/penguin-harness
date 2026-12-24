# 新增进程内 gitoxide Agent State 引擎与设置里的引擎切换

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `plugins/agent-state-gix`, `plugins/agent-state-gitcl`, `server`, `web`
- **PR:** [#1941](https://github.com/Prism-Shadow/penguin-harness/pull/1941)

[English](2026-12-03-agent-state-git-engine.md)

新增 `@penguinharness/agent-state-gix` 作为默认预装的 Agent State Git 引擎，基于进程内 `gitoxide` 原生扩展覆盖全 8 个桌面与服务端平台；保留 `@penguinharness/agent-state-gitcl` 作为可选内置 Git 命令行引擎；并在「设置 › 服务端 › 高级」新增 **Agent State 引擎** 切换选项。

## 细节

- 新增 `@penguinharness/agent-state-gix`（`0.1.0`），以 Rust（`gitoxide` + N-API `NativeRepo`）实现统一的 `GitEngine` / `GitRepo` 契约，并提供 Linux（`x86_64`/`aarch64` gnu glibc 2.28 与 musl）、macOS（`arm64`/`x64`）和 Windows（`x64`/`arm64` MSVC）全 8 平台原生子包。
- 在内置插件索引中保留 `@penguinharness/agent-state-gitcl`（`0.1.0`，`preinstall: false`），通过纯 Git plumbing 命令读写完全字节兼容的 bare `agent_state.git` 仓库。
- 在「设置 › 服务端 › 高级」新增管理员可见的 **Agent State 引擎** 下拉框，直接在选项内展示各引擎版本，切换至未加载的内置引擎时自动启用并热生效，无需重启服务。
- 为独立发版插件 tag（`<pkg>/v<x.y.z>`）新增按月聚合滚动 Pre-release（`plugins/YYYY-MM`）发布流程与基于 Keep a Changelog 规范的变更日志收集/抽取脚本（`scripts/plugin-changelog.mjs`）。
