# Web App：再删除三个已无引用的对话源文件

- **Date:** 2026-12-24
- **Type:** refactor
- **Scope:** `session`

[English](2026-12-24-unused-route-hooks.md)

删除 `library/session/src/web/chat/session/` 下三个只互相引用的文件：`use-chat-inputs.ts`、`use-routed-session.ts` 与 `use-session-lifecycle.ts`。对话页的输入、路由与生命周期都来自 `main-chat-inputs.tsx`、`main-chat-routing.tsx` 与 `main-chat-lifecycle.tsx`。旧文件仍要通过编译，因此对话列表每次改动都得改两处。应用行为没有任何变化。
