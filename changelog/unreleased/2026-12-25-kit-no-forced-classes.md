# Kit parts no longer force most of their styles

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `kit`

[中文版](2026-12-25-kit-no-forced-classes.zh.md)

Many of the kit's own classes carried `!`, so a page couldn't change them without a `!` of its own. The parts look the same as before.

## Details

- A plain class on a `Command`, a `SelectTrigger` in a `PageHeader`'s menu or a `Sidebar` in an `AppShell` now takes effect.
- The search field of a `Command` or of a `Combobox` popup never gets the edge of an `InputGroup`, so nothing has to take it off again.
- Eight forced classes stay, each with its reason in the source: they set the size of an icon or a spinner that brings its own, or replace a value that Base UI writes on the element.
- The kit's type declarations, which an Agent reads while it writes a page, are 1,600 bytes shorter: a comment no longer has two lines for its signs alone.
