# A package can't leave room for new work by hand

- **Date:** 2026-12-25
- **Type:** process
- **Scope:** `ui-rules`, `scripts`

[中文版](2026-12-25-tight-limits.zh.md)

`node scripts/check-ui-rules.mjs --tight` fails when a limit is higher than what the scan finds. Such a limit let new work by hand in without a word, as long as it stayed under the old number.

## Details

- It names each limit in `library/ui-rules/hand-limits.json` and `old-library-limits.json` that is too high, with the number found. `--update-baseline` lowers them.
- It is meant for the closing check of a package. Without the switch the check says nothing about it, so a branch may leave the lowering to the package.
