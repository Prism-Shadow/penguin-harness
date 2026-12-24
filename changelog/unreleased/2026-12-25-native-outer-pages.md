# The pages around the app look like the app

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `desktop`, `server`, `model`, `browser-extension`, `docs`

[简体中文](2026-12-25-native-outer-pages.zh.md)

What you see before the app is up, or outside it, is now drawn with the app's own parts, in light and dark: the desktop app's start window, the browser page while PenguinHarness starts, the page a model provider's sign-in ends on, and the Chrome extension's popup and settings.

- The start window's bar shows how many steps are done and how many are left. If a start fails, it says in plain words what happened, where it stopped and, when the server gave no reason, what to do. The window is only as high as what it says.
- The browser page while PenguinHarness starts also takes the theme and text size you chose in the app.
- The page after a sign-in at a model provider is now in Chinese too, and says what to do when the sign-in didn't work.
- The extension's popup shows the current tab first, with one button to hand it over or take it back, and one switch to pause all agents. When a server asks for Chrome’s cookies, neither answer is highlighted. Language and theme are now in the extension's settings. A wrong address or pairing code is explained under its field. The extension asks for the same permissions as before.
