# Pull requests and pushes to main test on Linux only; macOS and Windows run nightly

- **Date:** 2026-12-08
- **Type:** process
- **Scope:** `ci`
- **PR:** [#2082](https://github.com/Prism-Shadow/penguin-harness/pull/2082)

[中文版](2026-12-08-ci-linux-only-per-push.zh.md)

A pull request's CI and a push to `main` no longer start any job on a macOS or Windows runner: no `test-macos` or `test-windows` shard, no `installer-windows`, and only the Linux leg of `runtime`. The planner decides it in one place (`crossOSRequested` in `scripts/ci-plan.mjs`): macOS and Windows run on the `schedule` event or when the run passes `platforms: all`. The nightly workflow, the release's validation and the `ci:full` label pass it, so all three still test every platform, and `ci.yml`'s manual run gained a `platforms` input (`all` by default) for running the full matrix on a branch: `gh workflow run ci.yml --ref <branch> -f platforms=all`.

The planner still recognises OS-sensitive input (an OS-coupled package's own sources, an OS-named or OS-branched file, the lockfile, the installer or runtime paths). It no longer selects jobs; on a pull request it adds a notice and a line in the plan summary with the command that runs macOS and Windows on that branch. The Windows installer job now follows its own selection, `windows_installer`, in the plan and in the required `ci` gate.
