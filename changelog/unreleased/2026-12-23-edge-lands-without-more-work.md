# Letting go of a panel's edge costs no more frames

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `kit`, `session`

[中文版](2026-12-23-edge-lands-without-more-work.zh.md)

After you let go of the side panel's edge, the app is ready for the next thing at once. It had gone on laying out the page for up to a third of a second, although nothing moved any more, and had drawn every panel again.

## Details

- The panel still slides when it opens and closes, and when Escape takes a drag back.
