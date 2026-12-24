# The window is two surfaces side by side, and the sidebar is much brighter

- **Date:** 2026-12-24
- **Type:** feature
- **Scope:** `web`, `ui`, `kit`, `setting`, `desktop`

[中文版](2026-12-24-two-surfaces.zh.md)

The sidebar is now one bright, neutral gray from the top of the window to the bottom. Beside it the bar and the page are one white surface, with a thin line between the two and one under the bar. The frame, the rounded corners and the shadow around the page are gone, in light and dark mode.

## Details

- The gray stays the same over any desktop and any background picture, with only a trace of what lies behind. Over a background picture the sidebar used to be the darkest.
- A background picture now lies under the bar as well.
- The row you are on is darker than the sidebar in light mode and lighter in dark mode, without a border. It used to be white.
- Settings and the side panels stand on the same surface as the page.
- On macOS, the middle of the sidebar's transparency slider is the new gray; toward the clear end more of the desktop shows, as before.
- **For themes:** a sidebar color of your own and the other theme packs keep their colors. `--sidebar-accent` is now a see-through part of the ink instead of white.
