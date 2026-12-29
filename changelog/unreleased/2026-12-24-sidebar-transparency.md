# Settings has a slider for the sidebar's transparency on macOS

- **Date:** 2026-12-24
- **Type:** feature
- **Scope:** `web`, `ui`, `kit`

[中文版](2026-12-24-sidebar-transparency.zh.md)

In the desktop app on macOS, Settings › Appearance has a new row, Sidebar transparency. It sets how much of the desktop shows through the sidebar. The sidebar follows the slider while you drag it, and Undo changes puts it back. Restore the default look resets it too. The left end is the default. In a theme with its own sidebar color, the default is in the middle, and the left end makes the sidebar opaque.

## Details

- The value belongs to this Mac: it isn't saved to your account, and it is there from the first frame after a start.
- Toward the clear end, secondary text moves closer to the main text's color, so it stays readable over a bright and a dark desktop. In light mode the default gray sidebar gives up nearly all of its own color there, because the macOS material already hides most of the desktop. A sidebar color of your own keeps its hue; only a nearly gray one turns plain gray at the clear end.
- The row is there only while the desktop can show through: not in a browser, on Windows or Linux, under "Reduce transparency", over a background picture, or in Primer, Console and Doodle.
- The background picture's own slider is now called Picture transparency in English, so the two can't be confused.
