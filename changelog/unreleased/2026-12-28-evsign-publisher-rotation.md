# Allow the Windows signing tool to change publishers

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `desktop`, `.github/workflows`
- **PR:** [#2569](https://github.com/Prism-Shadow/penguin-harness/pull/2569)

[中文版](2026-12-28-evsign-publisher-rotation.zh.md)

Windows builds kept downloading the latest EVSign CLI from the vendor. The build checked for a valid Authenticode signature and a signing certificate after download and before each use, and dropped the publisher name check.
