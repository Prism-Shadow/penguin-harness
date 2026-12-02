# `@prismshadow/penguin-ui` 新增组合式基础组件与具名图标导出，全仓前端调用方完成无视觉变更的 API 迁移

- **Date:** 2026-12-01
- **Type:** feature
- **Scope:** `ui`, `web`, `library`, `plugins`, `docs`
- **PR:** [#2015](https://github.com/Prism-Shadow/penguin-harness/pull/2015)

[English](2026-12-01-standardize-ui-primitives-api.md)

`@prismshadow/penguin-ui` 新增了 `@prismshadow/penguin-ui/primitives`、`@prismshadow/penguin-ui/icons` 子路径导出以及映射到 `--ui-*` 的语义化变量别名；Web App、各业务域 `web` 半区与插件前端完成了弹窗、确认框、下拉菜单、提示条、卡片、标签页、表单标签及 JSX 图标向组合式 API 的迁移，同时完整保留四套内置主题下的视觉表现、主题类名与根入口旧导出。

## 细节

- 新增 `@prismshadow/penguin-ui/primitives`，提供组合式 `Dialog*`、`AlertDialog*`、`DropdownMenu*`、`Card*`、`Alert*`、`Tabs*`、`Table*`、`Button`、`IconButton`、`Label`、`Separator`、表单与反馈基础组件及 `cn()`，底层继续复用既有 `--ui-*` 令牌类名、主题钩子（`ui-frame`、`ui-glass`、`ui-scrim`、`ui-edge`）、Esc 层级栈、焦点捕获与视口 Portal 定位。
- 新增 `@prismshadow/penguin-ui/icons`，基于 `GlyphIcon` 与四套主题的 `ICONS` 注册表封装具名图标组件，并完整保留 `@prismshadow/penguin-ui` 根入口的既有导出。
- 在 `packages/ui/src/theme.css` 中将 `--background`、`--foreground`、`--card`、`--popover`、`--primary`、`--secondary`、`--muted`、`--destructive`、`--border`、`--input`、`--ring` 及其 Tailwind 工具类桥接到 `--ui-*` 令牌契约。
- 在 Workbench TSX 运行时、独立 `.d.ts` 类型包、`.harness/README.md` 说明及预编译 Workbench 工具类样式表中接入 `@prismshadow/penguin-ui/primitives` 和 `@prismshadow/penguin-ui/icons`，并同步更新 `skills` 文档页及 `penguin-plugin`、`web-design`、`penguin-harness-frontend` 技能文档。
- 将 `packages/ui/src/components`、`packages/web`、`library/*/src/web` 与 `plugins/*/src/web` 中的 UI 调用点及原语导入全量迁移至组合式原语与具名图标，新增 `scripts/verify-ui-migration.mjs` AST 校验脚本，并扩展 `hooks`、`deslop`、`form-commit-guard`、`control-size`、`consequential-confirms`、`disclosure-anchor`、`notice-chart-hooks`、`no-native-title` 与 `todo-notice` 静态守卫。
