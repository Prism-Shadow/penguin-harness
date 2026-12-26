# Plugin installs can be watched to the end, and removals say what they reach

- **Date:** 2026-12-24
- **Type:** feature
- **Scope:** `library/plugin`, `web`

[中文版](2026-12-24-plugin-removals-say-what-they-reach.zh.md)

A plugin's row, card and detail show the same action: **Install**, **Open** where there is something to open, or its status with an icon. While it installs, also on an Agent, they show the step, and a press brings the install guide back. The guide shows **Step 1 of 3** beside its title, and says how an install it was opened to watch has ended.

**Remove from Agent** takes the plugin off one Agent and keeps the package on the server. **Uninstall from server** also takes it off every Agent. A built-in plugin offers **Remove from this Project** instead, and its files stay. The titles and buttons of the dialogs use the same words.

In the detail, the screenshot shown as the cover is no longer repeated below it, and a downloaded plugin without a server module shows its README. A download's percentage never passes 100.
