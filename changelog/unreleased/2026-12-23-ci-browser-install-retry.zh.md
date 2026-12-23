# CI 安装浏览器时，重试不再被自己锁住

- **Date:** 2026-12-23
- **Type:** process
- **Scope:** `ci`, `tooling`
- **PR:** [#2341](https://github.com/Prism-Shadow/penguin-harness/pull/2341)

[English](2026-12-23-ci-browser-install-retry.md)

软件包镜像较慢时，第二次安装 Playwright 浏览器会在两秒内因 dpkg 的锁失败，`browser-smoke` 也随之失败。锁来自第一次安装：`timeout` 以任务用户的身份运行，停不掉通过 `sudo` 启动的 `apt-get`，它仍在继续安装。现在 `scripts/install-playwright-browsers.sh` 会先等这个 `apt-get` 结束再重试，最多再等一个时限（300 秒），超时会写明原因。
