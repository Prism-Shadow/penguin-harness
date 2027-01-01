# CI files its builds on Windows again

- **Date:** 2027-01-01
- **Type:** process
- **Scope:** `ci`, `tooling`
- **PR:** [#2629](https://github.com/Prism-Shadow/penguin-harness/pull/2629)

[中文版](2027-01-01-windows-build-cache.zh.md)

The Windows runtime job of the nightly and release runs builds again. Since [#2600](https://github.com/Prism-Shadow/penguin-harness/pull/2600) it stopped at its first package, because GNU tar read the drive letter of the archive's path as the name of another computer. `scripts/ci-build-cache.mjs` now gives tar the archive through its standard streams.
