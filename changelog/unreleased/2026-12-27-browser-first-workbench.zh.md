# 用 Browser-First 整理工作台

- **Date:** 2026-12-27
- **Type:** feature
- **Scope:** `library/workbench`, `examples/browser-first`

[English](2026-12-27-browser-first-workbench.md)

宿主现在可以在一个工作台的导航栏旁显示另一个工作台。Browser-First 使用这项能力，单独分发。将 `examples` 下的 `browser-first` 文件夹压缩成 ZIP，导入智能体后，在应用中心打开。

## 细节

- 首次打开工作台时，它会加入当前工作区。再次打开会回到它所在的工作区。遇到同名智能体时，可以通过 ID 区分它们的应用。
- 左侧切换标签页，右侧继续编辑，不必离开 Browser-First 返回应用中心。
- 刷新后会恢复工作区和选中的应用，即使它改了默认打开的标签页。未保存的草稿可能因刷新而丢失。
