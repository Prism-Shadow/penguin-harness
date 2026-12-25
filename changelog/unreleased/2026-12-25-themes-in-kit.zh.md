# 主题移入组件库

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `kit`, `theme-pack`, `web`, `server`

[English](2026-12-25-themes-in-kit.md)

Frost、Primer、Console 和 Doodle 四个主题、它们的字体、首次绘制前设置主题的脚本和壁纸，现在都属于 `@prismshadow/penguin-kit`。各个主题的外观没有变化，用户自制或导入的主题也保持原样。

## 细节

- 组件库新增导出 `./theme.css`、`./themes`、`./themes/*`、`./theme-fonts.css`、`./boot` 和 `./credits`。`packages/kit/src/themes/vite-plugin.ts` 里的 `penguinThemes()` 会把主题文件和字体许可写进构建结果。
- 检查导入主题的规则移到了 `@prismshadow/penguin-theme-pack`，服务端不再从 `@prismshadow/penguin-ui` 读取。主题的测试也在那里。
- 应用已经不再绘制的组件，其样式规则留在旧组件库里，没有一起移过来。已安装的插件如果用 `@prismshadow/penguin-ui` 绘制界面，外观保持不变：只有这类插件运行时，页面才会加载这些规则。
- 版权信息页新增组件库自带的字体 Geist 和 Geist Mono，去掉了只有官网使用的 Sora。
