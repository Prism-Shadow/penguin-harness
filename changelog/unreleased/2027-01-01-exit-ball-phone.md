# On a phone, the exit button of a full-screen app no longer covers the app's own buttons

- **Date:** 2027-01-01
- **Type:** fix
- **Scope:** `web`, `library/workbench`
- **PR:** [#2626](https://github.com/Prism-Shadow/penguin-harness/pull/2626)

[中文版](2027-01-01-exit-ball-phone.zh.md)

On a page narrower than 768px, the round **Exit full screen** button of a full-page workbench is tucked away each time the page opens. Before, it rested in the bottom-right corner, on top of an app's **Add** or **Next**. A handle at the edge of the screen, 24px wide there instead of 14px, brings it back. Wider pages are unchanged.
