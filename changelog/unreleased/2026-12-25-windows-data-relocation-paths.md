# Windows data relocation now rewrites forward-slash and case-variant paths, and `modelVisiblePath` strips `\\?\`

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `core`

[中文版](2026-12-25-windows-data-relocation-paths.zh.md)

Resuming sessions or rewriting config files after a Windows data directory move now rewrites forward-slash (`C:/...`) and case-variant Windows paths, and `modelVisiblePath` strips `\\?\` and `\\?\UNC\` prefixes before converting separators.

## Details

- Updated `rewriteTextPaths` in `packages/core/src/state/layout-migration/rewrite.ts` to normalize trailing separators on moves and rewrite double-escaped backslash, native backslash, and forward-slash Windows paths case-insensitively.
- Added `stripWindowsExtendedPrefix` in `packages/core/src/internal/model-visible-path.ts` so `\\?\C:\...` and `\\?\UNC\server\share\...` resolve to `C:/...` and `//server/share/...` instead of invalid `//?/...` paths.
- Added cross-platform and Windows tests in `packages/core/test/windows-data-location.test.ts` and `packages/core/test/model-visible-path.test.ts`.
