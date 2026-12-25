# Nothing in the app is made by hand beside the kit

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `ui-rules`, `kit`, `web`, `model`

[中文版](2026-12-25-nothing-by-hand.zh.md)

The check on UI code refuses the first control, box or line that a screen of the app draws itself without saying why. Until now each folder had room for some.

## Details

- The check also finds parts without round corners: frames, bars, lines and rows that light up.
- The row that names the chats waiting for you is the kit's outlined button.
- In a chosen row that is off, the tick is as clear as in other controls that are off.
- A large badge rounds only the button at its end.
