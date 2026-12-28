# CI's browser install no longer locks out its own retry

- **Date:** 2026-12-23
- **Type:** process
- **Scope:** `ci`, `tooling`
- **PR:** [#2341](https://github.com/Prism-Shadow/penguin-harness/pull/2341)

[中文版](2026-12-23-ci-browser-install-retry.zh.md)

On a slow package mirror, the second attempt to install Playwright's browsers failed within two seconds on dpkg's lock, and `browser-smoke` failed with it. The lock belonged to the first attempt: `timeout` runs as the job's user and cannot stop an `apt-get` started through `sudo`, which went on installing. `scripts/install-playwright-browsers.sh` now waits for that `apt-get` before it tries again, for at most one more limit (300 s), and says so when the wait runs out.
