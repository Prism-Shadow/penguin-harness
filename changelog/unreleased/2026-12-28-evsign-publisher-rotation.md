# Verify the Windows signing tool when its publisher changes

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `desktop`, `.github/workflows`
- **PR:** [#2569](https://github.com/Prism-Shadow/penguin-harness/pull/2569)

[中文版](2026-12-28-evsign-publisher-rotation.zh.md)

Windows builds download a specific EVSign CLI version and check its SHA-256, Authenticode signature and timestamp after download and before each use. Only the packaging step receives the signing key.
