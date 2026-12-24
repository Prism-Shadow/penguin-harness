# 搭建 Skill 以一次在运行中看到的改动收尾

- **Date:** 2026-12-24
- **Type:** docs
- **Scope:** `skills`, `contributing`
- **PR:** [#2485](https://github.com/Prism-Shadow/penguin-harness/pull/2485)

[English](2026-12-24-setup-first-change.md)

- `.agents/skills/penguin-harness-setup` 新增第六步：改掉 Web App 的标题，在运行中的开发实例里看到它，运行覆盖这个文件的测试，然后还原。
- `CONTRIBUTING.zh.md` 说明了没有写权限时怎样开 PR：从自己的 fork 提交。
- `corepack enable` 与全局 `npm install` 都没有写入权限时，搭建 Skill 把 pnpm 装到 `~/.local`。
