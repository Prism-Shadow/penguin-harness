# The setup Skill ends with a first change seen in the running app

- **Date:** 2026-12-24
- **Type:** docs
- **Scope:** `skills`, `contributing`
- **PR:** [#2485](https://github.com/Prism-Shadow/penguin-harness/pull/2485)

[中文版](2026-12-24-setup-first-change.zh.md)

- `.agents/skills/penguin-harness-setup` gained a sixth step: change the Web App's title, see it in the running development instance, run the suite that covers the file, then undo it.
- `CONTRIBUTING.md` says how to open a pull request without write access: from a fork.
- The setup Skill installs pnpm under `~/.local` where neither `corepack enable` nor a global `npm install` may write.
