# 应用的图标不再来自旧组件库

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `web`, `web-plugin`, `kit`

[English](2026-12-25-named-icons.md)

页面或插件按名字指定的图标，现在用 Lucide 或侧边栏自己的图标绘制。以前能用的名字都还能用。

## 细节

- 名字列在 `packages/web/src/lib/named-icons.ts`。
- 插件给链接菜单添加的一行，可以用名字指定图标（`LinkRow.icon`）；在 `glyph` 里传路径数据的写法仍然有效。
- `AgentAvatar` 的尺寸可以用 rem，例如 `size="1rem"`，会随文字大小变化。
- 删除了已经没有地方使用的图标表。
