# 按 Home 统一唯一激活版本与 Manifest 显式激活

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `installer`, `server`, `machine`

[English](2026-12-18-activate-home-release.md)

为每个 Home 统一单一权威激活版本选择（`<root>/hmr/harness.json`），使普通服务端启动与可选的固定 manifest 安装共用同一套 carried-store 校验与原子提交逻辑。

## 细节

- 普通启动路径（`packages/server/src/boot.ts` 与 `packages/server/src/carried-image.ts` 中的 `syncCarriedImage`）仅在空 Home 上初始化一次，遇到已有有效选择时无论载体新旧均保持现状；遇到损坏或包含符号链接的 Home 存储时直接 fail-closed，拒绝静默回退到内置构建。
- 可选的 `install.sh --manifest <path|url> --registry <url>` 使用内置 Linux x64 运行时的 `bootstrap.mjs` 完成暂存（不依赖系统 Node），并通过 `dist/carried-image.js` 对已停止的 `PENGUIN_HOME`（默认 `~/.penguin/data`）显式激活 carried 镜像，同时保持常规非 manifest 安装流程不变。
- 显式激活通过 `<root>/server.owner`（`acquireRootOwner`）加锁互斥，拒绝覆写运行中的 Home；在单一原子重命名 `harness.json` 之前校验实际暂存内容及已有 carried 命名空间，对符号链接严格 fail-closed。
- `install.sh` 将 Home 激活记录到 `.swap-journal`，在中断或重启恢复时通过 `verify-committed` 判定提交状态：明确未提交则回滚旧安装，已提交则保留切换结果且不误报失败，状态不确定时保留备份与日志不作破坏性修改。
