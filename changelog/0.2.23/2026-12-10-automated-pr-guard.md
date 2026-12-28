# A workflow flags unsupervised automated pull requests

- **Date:** 2026-12-10
- **Type:** process
- **Scope:** `ci`
- **PR:** [#2136](https://github.com/Prism-Shadow/penguin-harness/pull/2136)

[中文版](2026-12-10-automated-pr-guard.zh.md)

The new **Automated PR guard** workflow (`.github/workflows/automated-pr-guard.yml`) labels a pull request `AI generated`, posts a fixed comment and closes it when four signals hold together. The author is an outside account that is not on `.github/automated-pr-allowlist.txt`. The pull request closes only issues that other people opened. The author never commented on those issues before opening it. In the preceding seven days, the author opened at least five pull requests across at least three other repositories. Auto-close is on from the start; setting `DRY_RUN: "true"` in the workflow switches it to label-only for testing. The `human-verified` label, or a maintainer reopening a pull request the guard closed, exempts that pull request. The workflow runs on `pull_request_target` and reads only the GitHub API, never the pull request's code. Its rules live in `.github/scripts/automated-pr-guard.mjs`, tested in CI's script-regression step. CONTRIBUTING now asks new contributors to comment on an issue before fixing it.
