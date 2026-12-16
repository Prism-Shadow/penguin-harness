# Playwright installation retries wait for the package lock

- **Date:** 2026-12-16
- **Type:** process
- **Scope:** `ci`
- **PR:** [#2283](https://github.com/Prism-Shadow/penguin-harness/pull/2283)

[中文版](2026-12-16-playwright-apt-lock.zh.md)

The CI installer began waiting for apt to release the dpkg lock before retrying a blocked Playwright installation. The wait counts toward the existing retry timeout.
