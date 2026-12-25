# 页面手动改组件的四种写法，现在都有了属性

- **Date:** 2026-12-25
- **Type:** feat
- **Scope:** `kit`

[English](2026-12-25-kit-insides.md)

以前组件没有对应的属性，页面只能用自己的 class 去改。现在可以直接写属性。

## 细节

- `Button variant="link"` 的宽度就是文字的宽度，能和周围的文字对齐，可点击的高度仍有 24 px。
- `Button shape="pill"` 两端是圆的，`Textarea variant="code"` 用来输入代码，`Card flush` 让表格或列表一直铺到卡片边缘。
- `CardContent` 里没有边框的 `ItemGroup`，条目和卡片的文字对齐。
- 组件内部的颜色、阴影和尺寸改用有名字的档位，不再直接写数字。
