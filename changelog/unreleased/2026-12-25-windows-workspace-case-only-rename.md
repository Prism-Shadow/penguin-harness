# Fixed case-only file and folder renames and trailing backslash checks on Windows

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `workspace`

[中文版](2026-12-25-windows-workspace-case-only-rename.zh.md)

Case-only renames (`a.txt` to `A.txt`, `docs` to `Docs`) now succeed on Windows and other case-insensitive filesystems instead of failing with HTTP 409 `target_exists`.

## Details

- Added `isCaseOnlySameEntry` in `library/workspace/src/workspace-files-service.ts` to verify via `readdir` and `lstat({ bigint: true })` that the source and destination are two casings of the same single directory entry before renaming in place, while still refusing overwrites on case-sensitive filesystems.
- Added `endsWithPathSep` so trailing backslashes on Windows are rejected the same way as trailing forward slashes in `write`, `createEntry`, `move`, and `remove`.
- Added file and folder case-only rename tests in `packages/server/test/workspace-files-create-move.test.ts`.
