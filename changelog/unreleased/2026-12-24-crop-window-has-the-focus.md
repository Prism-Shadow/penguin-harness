# Cropping a picture works from the keyboard

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `kit`, `web`

[中文版](2026-12-24-crop-window-has-the-focus.zh.md)

After you chose a new avatar, the keyboard stayed on the page behind the crop window, and Tab went to the fields there. Now the crop window opens with the focus on its zoom slider, and Tab stays inside.

## Details

- The same goes for an Agent's and an employee's picture, and for any window whose first control appears a moment late.
- The zoom slider is one Tab stop instead of two, and screen readers read it as "Zoom" instead of "Zoom (1/2)".
