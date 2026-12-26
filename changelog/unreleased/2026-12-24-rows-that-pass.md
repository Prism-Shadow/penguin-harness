# Steps that slide past the pointer no longer light up

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `kit`

[中文版](2026-12-24-rows-that-pass.zh.md)

When a run of steps opened, closed or scrolled while the pointer was still, every step that passed under it lit up and faded again. Now only the step you point at lights up, and a long run at the end of a conversation opens and closes more smoothly.

## Details

- When the list stops, the step under the pointer lights up as usual.
- Moving the pointer or clicking counts at once, also while the list is moving.
