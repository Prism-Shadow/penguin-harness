# Unify ZIP archive reading on async yauzl and remove hand-rolled parser

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `library/http`, `library/plugin`, `library/agent`, `library/workbench`, `packages/server`
- **PR:** [#2652](https://github.com/Prism-Shadow/penguin-harness/pull/2652)

[中文版](2027-01-02-http-zip-yauzl.zh.md)

Replaced the hand-rolled EOCD and central-directory binary parser in `@prismshadow/penguin-library-http/zip-entries` (`specialEntries`) and the `fflate.unzipSync` upload readers across `library/http`, `library/plugin` (skills, hooks, plugins), `library/agent`, and `library/workbench` with a single async streaming `yauzl` reader (`readZipEntries`, `specialEntries`, `zipFirstTopDirectory`, `unzipBounded`).

Breaking SDK change: `specialEntries` and `unzipBounded` (also re-exported from `@prismshadow/penguin-server/plugin`) now return `Promise`s; callers must `await` both helpers. Archive uploads now validate ZIP64 central directories, single-disk directory extent, Unix symlinks and special files, local file header signatures and bounds, streaming uncompressed caps, and central-directory CRC-32 in one pass without dual-parser drift.
