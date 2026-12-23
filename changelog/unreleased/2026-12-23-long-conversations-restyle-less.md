# Long conversations restyle only what changes

- **Date:** 2026-12-23
- **Type:** perf
- **Scope:** `kit`

[中文版](2026-12-23-long-conversations-restyle-less.zh.md)

In a long conversation, every step or message that appeared made the browser restyle the whole conversation. Now it restyles only what the change touches. Nothing looks different.

## Details

- In a conversation with a run of a hundred steps, adding one element restyled 2,229 others. It is now 115.
- Two style rules caused this: one for groups of buttons, which no longer matched anything, and one that dims the label of a disabled field, which still does.
- A test keeps rules of this kind out of the Kit.
