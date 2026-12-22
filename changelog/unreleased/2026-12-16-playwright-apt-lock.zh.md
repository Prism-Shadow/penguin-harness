# 安装 Playwright 时重试停滞的 apt 下载

- **Date:** 2026-12-16
- **Type:** process
- **Scope:** `ci`
- **PR:** [#2283](https://github.com/Prism-Shadow/penguin-harness/pull/2283)

[English](2026-12-16-playwright-apt-lock.md)

在 GitHub 托管的 Linux 运行器上，Playwright 安装脚本让 apt 重试停滞的下载并等待 dpkg 锁释放。脚本沿用原有安装时限，退出时移除临时配置。
