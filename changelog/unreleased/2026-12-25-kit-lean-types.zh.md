# 组件库的类型声明缩短了十分之一

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `kit`, `web`

[English](2026-12-25-kit-lean-types.md)

Agent 写页面时会读组件库的类型声明。类型已经说明的内容，声明里不再重复。

## 详情

- 组件签名只写一次属性：用 `props: Props` 代替 `{ className, …props }: Props`。
- `ReactElement` 不再写出默认的类型参数，缩进改用制表符。
- `export` 直接写在每个声明前，不再在末尾重复列出名称。
- 内置文案的说明留在源码里。站点的多语言页面列出两种语言的全部文案。
- 所有导出的类型都和以前相同。
