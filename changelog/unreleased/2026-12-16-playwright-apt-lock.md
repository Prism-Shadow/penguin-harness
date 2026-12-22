# Playwright installation retries stalled apt downloads

- **Date:** 2026-12-16
- **Type:** process
- **Scope:** `ci`
- **PR:** [#2283](https://github.com/Prism-Shadow/penguin-harness/pull/2283)

[中文版](2026-12-16-playwright-apt-lock.zh.md)

On GitHub-hosted Linux runners, the Playwright installer configured apt to retry stalled downloads and wait for the dpkg lock. It kept the existing installation deadlines and removed the temporary settings on exit.
