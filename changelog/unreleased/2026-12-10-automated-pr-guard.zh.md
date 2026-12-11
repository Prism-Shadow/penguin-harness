# 新增工作流，标记无人监督的自动化 PR

- **Date:** 2026-12-10
- **Type:** process
- **Scope:** `ci`
- **PR:** [#2136](https://github.com/Prism-Shadow/penguin-harness/pull/2136)

[English](2026-12-10-automated-pr-guard.md)

新增的 **Automated PR guard** 工作流（`.github/workflows/automated-pr-guard.yml`）在四个信号同时成立时，给 PR 打上 `AI generated` 标签、发一条固定评论并关闭该 PR：作者是外部账号，且不在 `.github/automated-pr-allowlist.txt` 中；该 PR 关闭的 issue 全部由他人提交；作者在开 PR 之前从未在这些 issue 下留言；作者在此前七天内在至少三个其他仓库共开了至少五个 PR。自动关闭从首发即开启；在工作流中设置 `DRY_RUN: "true"` 可切换为仅打标签模式，供测试使用。带 `human-verified` 标签的 PR，或被维护者在守卫关闭后重新打开的 PR，均予以豁免。工作流基于 `pull_request_target` 运行，只读取 GitHub API，从不读取 PR 的代码。判定规则位于 `.github/scripts/automated-pr-guard.mjs`，并在 CI 的脚本回归步骤中测试。CONTRIBUTING 新增一条：新贡献者在修复 issue 之前先在 issue 下留言。
