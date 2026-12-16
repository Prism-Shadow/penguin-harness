# 重试安装 Playwright 时等待包管理器释放锁

- **Date:** 2026-12-16
- **Type:** process
- **Scope:** `ci`
- **PR:** [#2283](https://github.com/Prism-Shadow/penguin-harness/pull/2283)

[English](2026-12-16-playwright-apt-lock.md)

CI 重试安装 Playwright 时，如果 apt 仍持有 dpkg 锁，安装脚本会稍后再试。等待时间计入原有的重试时限。
