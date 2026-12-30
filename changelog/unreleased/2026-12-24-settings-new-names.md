# Directions name the pages of the new Settings

- **Date:** 2026-12-24
- **Type:** docs
- **Scope:** `docs`, `web`, `library/setting`, `library/session`, `plugins`, `browser-extension`

[中文版](2026-12-24-settings-new-names.zh.md)

- The documentation's Settings page follows the eight pages, and says where the options that left Settings are now. Its page on updates follows the app of today.
- The pages on Agents, models, plugins and the sidebar say how an update shows itself today and which button takes it, how a scheduled task is made, and what the approval modes are called.
- The page on Agents describes the Agent's page, its parts, its keys and the Agents list as they are, and the pages that lead there use the same names.
- The pages on models, plugins and the Web App use the names of today: the one **Add provider** menu, a provider's page with its key, the groups of the Plugins page, the App Center with its search, its recently used apps and the system apps, and what the sidebar still holds.
- Messages of the app, the `penguin` command and the plugins, their Skills and the other documentation pages lead to the place a setting has now.
- `node scripts/check-settings-names.mjs` fails when a text leads to a page or a card that Settings does not have. The tests of the Web App and of the documentation run it.
- The Settings search names a plugin only where the setting is on that plugin's own page, and no longer offers the system's notification permission as a setting of its own: its words find the notifications switch.
