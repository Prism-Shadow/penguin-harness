# 以机械守卫与最简根目录 AGENTS.md 替代非结构化 Agent 技能文档

- **Date:** 2026-12-08
- **Type:** refactor
- **Scope:** `web`, `scripts`, `ci`, `docs`
- **PR:** [#2070](https://github.com/Prism-Shadow/penguin-harness/pull/2070)

[English](2026-12-08-agent-docs-guards-and-pruning.md)

将此前仅存在于面向 Agent 的 Markdown 文档中的仓库不变量转为 lint、脚本与 TypeScript AST 守卫，移除了 20 份未通过预登记盲法消融门槛的非运行时 `.agents/skills/**/*.md` 文档（250.8 KB），并在根目录新增受版本控制的最简 `AGENTS.md`（794 B）。

## 机械守卫

- 在 `.oxlintrc.json` 中为 31 个既有零环的 `packages/*/src` 与非 web `library/*/src` 源码目录启用 `import/no-cycle`。
- 新增 `scripts/check-repo-invariants.mjs`（`pnpm check:invariants`，已接入 CI `style` 作业）及自测 `scripts/test/check-repo-invariants.test.mjs`，覆盖 `library/* -> packages/server` 单向边界、`packages/core/src` 厂商/模型/环境变量隔离、前端禁用样式库、公站禁导 `GlyphIcon`/`MenuItem`、`changelog/unreleased/` 双语契约与互链校验、退役编号 `PRFC-0013`、博客图片禁 `raw.githubusercontent.com` 以及治理文档 `.agents/` 死链检查。
- 新增 `packages/web/test/frontend-conventions-guard.test.ts`，通过 AST 守卫与精确棘轮约束 `toastError(apiErrorText(...))`、模块级 `S.*` 提升、`<Input>`/`<Select>` 直接传 `w-*`、图片 `rounded-control`、双语函数型文案参数一致性、`cursor-pointer` 以及 soft `<Badge size="sm">` 误用。
- 修复了 `library/setting/src/web/profile-section.tsx` 中 `<Input className="w-48">` 漂移及 `packages/web/src/lib/strings-en.ts` 的 `_level` 参数显式占位。

## Agent 文档精简

- 在根目录直接跟踪最简 `AGENTS.md`（从 `.gitignore` 移除 `/AGENTS.md`），删除 20 份非运行时 `.agents/skills/**/*.md` 文件，同时完整保留 `prose.mjs` 运行时加载的 31 份提示词/配置模板与全部可执行脚本。
- 删除零引用的历史清单 `packages/docs/decisions/issue-293-session-fork.md`，并修复 `plugins/README.md`、`.github/CONTRIBUTING*.md`、`.github/PULL_REQUEST_TEMPLATE.md`、`changelog/README*.md` 与 `rfcs/README*.md` 中的过期路径、CI 命令表及 `.agents/skills/` 死链。
