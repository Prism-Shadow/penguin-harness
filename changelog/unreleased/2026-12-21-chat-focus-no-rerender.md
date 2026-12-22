# Returning to the window no longer re-renders the whole chat

- **Date:** 2026-12-21
- **Type:** fix
- **Scope:** `web`, `library/session`
- **PR:** [#2328](https://github.com/Prism-Shadow/penguin-harness/pull/2328)

[中文版](2026-12-21-chat-focus-no-rerender.zh.md)

The open conversation re-reads its Agent's thinking level and compaction threshold when the window regains focus. It used to do that by bumping a state counter, which made React render the whole chat page — transcript, file preview and composer — synchronously inside the `focus` event; on a long, streaming conversation that was one task of up to 178 ms each time the window came back. The `focus` listener now starts the read directly, and the page renders only if the values that come back differ from the ones on screen.

## Details

- A `focus` that arrives while a read is in flight joins it instead of starting another.
- Saving a new compaction threshold from the context ring still re-reads the config at once; an older read still in flight is discarded so it cannot overwrite the value just saved.
