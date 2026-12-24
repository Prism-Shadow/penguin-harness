# The Nightly report shows what is new

- **Date:** 2026-12-23
- **Type:** process
- **Scope:** `ci`, `web`
- **PR:** [#2436](https://github.com/Prism-Shadow/penguin-harness/pull/2436)

[中文版](2026-12-23-nightly-comparison.zh.md)

- The `nightly-failure` issue lists every failed test instead of the first four of a job: the ones that did not fail the night before first, then the ones that still fail and the ones that no longer do. While the issue is open, a night on which nothing new fails adds no comment; the run's summary has the comparison either way.
- A job is compared with the last night it ran, so a night without a macOS runner does not make old macOS failures new.
- `packages/web/e2e/run.sh` writes the mock's and the server's output to `packages/web/e2e-logs/` again (`E2E_LOG_DIR` overrides it), prints the end of both when a run fails, and stops at once when the build, the mock or the server does not come up. The Nightly and the pull-request browser job upload these logs with a failure.
