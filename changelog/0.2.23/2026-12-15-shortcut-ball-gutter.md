# Web: the floating shortcuts ball no longer covers the conversation

- **Date:** 2026-12-15
- **Type:** fix
- **Scope:** `library/session`, `web`
- **PR:** [#2248](https://github.com/Prism-Shadow/penguin-harness/pull/2248)

[中文版](2026-12-15-shortcut-ball-gutter.zh.md)

At 1024px wide, the floating 「快捷方式」 / Shortcuts ball on the conversation's right edge sat over the transcript: on pending approval cards and on the right edge of message bubbles. While the ball is shown, the transcript column now keeps a right gutter for it.

## Details

- The column's right edge stays at least 112px from the chat body's right edge: the ball's 32px inset, its 56px diameter and 24px of space. The caption under the ball also falls inside the gutter.
- Only the right padding grows, and only by what the centred column's own margin is missing. At 1440px nothing moves and the column stays centred over the input box. At 1024px the column ends before the ball.
- Below the phone breakpoint there is no gutter, and the ball floats over the transcript's edge as before.
- When the right dock opens or the ball is hidden, the column takes back the full width.
- The conversation outline rail decides whether it fits from the column's actual left margin.
- Design: [penguin-harness-design #721](https://github.com/Prism-Shadow/penguin-harness-design/pull/721).
