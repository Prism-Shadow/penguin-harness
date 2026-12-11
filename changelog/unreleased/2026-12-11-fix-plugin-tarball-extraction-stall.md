# Plugins: finish extracting a larger local tarball

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `library/plugin`
- **PR:** [#2142](https://github.com/Prism-Shadow/penguin-harness/pull/2142)
- **Issue:** [#2130](https://github.com/Prism-Shadow/penguin-harness/issues/2130)

[中文版](2026-12-11-fix-plugin-tarball-extraction-stall.zh.md)

`penguin plugin install <file>.tgz` could exit 0 with no output and upload nothing: the tarball extraction paused its source for a write stream that was then ended before it drained, so the source was never resumed and the extraction never settled.

## Details

- `extractTarballToDirectory` now resumes the source when a write stream finishes, not only when it drains.
- Added a regression test in `library/plugin/test/tarball-extract.test.ts`.
