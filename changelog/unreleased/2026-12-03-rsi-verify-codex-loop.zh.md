# Codex 适配器六场景可执行验收循环

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `rsi-adapter`

[English](2026-12-03-rsi-verify-codex-loop.md)

`packages/rsi-adapter/scripts/verify-codex-loop.ts` 现已对真实适配器与可选 L3 镜像执行 PRFC-0028 六项签收场景，含轨迹仲裁与 pin、可见性缺口、带签名的 Skill 写回与回滚，以及异步 eval 任务。运行器已导出供 Vitest 使用，并加守卫使模块被 import 时 CLI 行为不变。