# 应用从旧组件库里取用的东西只能减少

- **Date:** 2026-12-25
- **Type:** process
- **Scope:** `ui-rules`, `scripts`

[English](2026-12-25-old-library-limit.md)

`node scripts/check-ui-rules.mjs` 现在会按名字统计应用还从 `@prismshadow/penguin-ui` 导入了什么；某个名字用得比以前多，检查就失败。已有替代写法的，提示里会写明该用什么。

## 细节

- 数量记在 `library/ui-rules/old-library-limits.json` 里，一共 551 处。`--update-baseline` 会把它调低，没有办法调高。
- 数量按整个应用计算，不按文件，所以拆分或移动界面代码不受影响。
- 测试、构建脚本、公开网站和工作台页面不计入：工作台页面还用不了新组件库。
