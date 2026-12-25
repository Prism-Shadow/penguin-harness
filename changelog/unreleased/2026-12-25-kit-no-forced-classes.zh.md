# 组件不再强制自己的大部分样式

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `kit`

[English](2026-12-25-kit-no-forced-classes.md)

组件库自己的很多 class 带着 `!`，页面想改就只能也写 `!`。现在去掉了，组件的样子和以前一样。

## 细节

- 写在 `Command`、`PageHeader` 菜单里的 `SelectTrigger`、`AppShell` 里的 `Sidebar` 上的普通 class 现在会生效。
- `Command` 和 `Combobox` 弹层里的搜索框不再先加上 `InputGroup` 的边框，也就不用再去掉。
- 还有 8 个强制的 class 保留下来，源码里都写了原因：它们给自带尺寸的图标或加载图标定大小，或者替换 Base UI 直接写在元素上的值。
- Agent 写页面时读的组件库类型声明短了 1,600 字节：注释不再有两行只放符号。
