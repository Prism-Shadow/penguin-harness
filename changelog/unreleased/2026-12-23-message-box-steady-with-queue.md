# Queued messages and the "/" list no longer push the conversation or the send button away

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `kit`, `session`

[中文版](2026-12-23-message-box-steady-with-queue.zh.md)

While the Agent works, messages you send wait in a list over the message box. When one joined the list or left it, the conversation jumped by a line, and the button that leads to its end flashed. Now the list grows and shrinks smoothly, and the end of the answer stays in view.

## Details

- In a low window, the list that `/` opens used to push the text and the send button below the window's edge. It now takes only the room that is left, and scrolls.
- That list now follows the arrow keys. Before, the chosen command left the view after the ninth.
- The row under the box shows once, when all its words are known, instead of filling in piece by piece. If the Agent's settings can't be read, it shows at once with what is known.
- In a low window, the hint with a folder's whole path opens above the box, so it no longer covers the text you are writing.
