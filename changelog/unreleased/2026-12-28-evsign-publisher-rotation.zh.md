# 允许 Windows 签名工具更换发布者

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `desktop`, `.github/workflows`
- **PR:** [#2569](https://github.com/Prism-Shadow/penguin-harness/pull/2569)

[English](2026-12-28-evsign-publisher-rotation.md)

Windows 构建继续下载官方最新版 EVSign CLI。构建流程在下载后和每次调用前检查 Authenticode 签名是否有效、签名证书是否存在，取消了对发布者名称的限制。
