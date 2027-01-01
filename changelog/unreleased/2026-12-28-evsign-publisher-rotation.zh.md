# 更换发布者后仍能验证 Windows 签名工具

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `desktop`, `.github/workflows`
- **PR:** [#2569](https://github.com/Prism-Shadow/penguin-harness/pull/2569)

[English](2026-12-28-evsign-publisher-rotation.md)

Windows 构建下载指定版本的 EVSign CLI，在下载后和每次调用前核对 SHA-256、Authenticode 签名和时间戳。只有打包步骤能读取签名密钥。
