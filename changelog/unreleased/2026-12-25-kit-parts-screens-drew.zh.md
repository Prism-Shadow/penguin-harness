# 组件库补上了各界面手写的部件

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `kit`, `kit-site`

[English](2026-12-25-kit-parts-screens-drew.md)

组件库以前缺少一些部件，Web App 的界面只好自己手写。现在组件库有了这些部件，每个都有文档页和示例。

## 细节

- 新组件：`MatchText`、`CornerCount`、`CornerDot`、`CornerMark`、`Listbox`（含 `listboxField`）、`DocumentFrame`、`IconText`、`CoveredPane`、`KeepRoom`、`CreateMenu`、`ConfirmDialog`、`SortableDropLine`、`CodeBlockMark`、`ChatHeaderStats` 和 `ChatHeaderFind`。
- `FindBarRow`、`FindBarAction` 和 `FindBarExtra`：查找栏所在的行较短时，把多出的控件收进菜单。
- 新外观：`ItemGroup` 和 `Empty` 的 `variant="outline"`、`Card` 的 `variant="floating"`、`Command` 的 `variant="plain"`。
- 新属性：`ResizablePanel` 的 `sizing`、`Image` 的 `fit`、选择框触发器的 `wrap`、`ItemActions` 的 `beside`、`Toggle` 的 `filled`、`TableRow` 的 `drop`、`TreeItemLabel` 的 `marked`。
- 新文字颜色：`text-success-ink`、`text-warning-ink`、`text-info-ink` 和 `text-destructive-ink`，在同色浅底上清晰可读。
- `FileUploadOverlay` 设了 `open` 时，外面不需要 `FileUpload`。`frame` 的虚线框略微内缩，用焦点色，并把下面的内容调淡；标签只占一行。
- 右键菜单不再超出窗口宽度。
