# 共享 UI 包新增 `/primitives` 与 `/icons` 入口

- **Date:** 2026-12-10
- **Type:** feature
- **Scope:** `ui`
- **PR:** [#2015](https://github.com/Prism-Shadow/penguin-harness/pull/2015)

[English](2026-12-10-ui-primitives-additive.md)

`@prismshadow/penguin-ui` 在根入口之外新增两个源码子路径。`@prismshadow/penguin-ui/primitives` 以 shadcn/ui 的复合写法提供包内组件：`Dialog*`、`AlertDialog*`、`DropdownMenu*`、`Alert*`，带 `CardTitle` / `CardDescription` / `CardAction` 的 `CardHeader` 与 `CardContent` / `CardFooter`，带 `TabsList` / `TabsTrigger` / `TabsContent` 的 `Tabs`，`TableHeader`、`Label`、`Separator` 以及不依赖第三方库的 `cn`；同时转出根入口的常用组件。`@prismshadow/penguin-ui/icons` 把 `ICONS` 的每个字形包成具名组件（`PlusIcon`、`SearchIcon` 等）。复合组件渲染出与根入口组件相同的 DOM，因此在各主题下外观一致。Web App 与画廊的新代码可以从这里导入；已有调用处、根入口的导出、npm 包与 Workbench 页面运行时都不变。

`theme.css` 新增 shadcn/ui 语义色名，作为已有令牌的工具类别名（`bg-card`、`text-muted-foreground`、`border-border` 等）。
