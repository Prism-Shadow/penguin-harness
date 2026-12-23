# Plugin market rows and cards share one action

- **Date:** 2026-12-16
- **Type:** feature
- **Scope:** `library/plugin`, `ui`, `ui-gallery`, `web`
- **PR:** [#2279](https://github.com/Prism-Shadow/penguin-harness/pull/2279)

[中文版](2026-12-16-market-storefront.zh.md)

Moved the version below each plugin cover and placed the same Install or Open button used in the list beside it. Both views show a placeholder until the installation state arrives.

## Details

- Install uses a download arrow on a solid button. Open shows a grasping hand on an outlined button. The same symbols appear in the market, plugin details and install guide. Hover or focus reveals the action and sweeps the fill down for Install or right for Open. Pressing adds an inner border. Reduced motion makes these changes instant.
- Installed plugins with nothing to open show a check with a status hint.
- In the list, on cards and in the detail view, a disc fills clockwise from twelve o'clock to show the actual download progress. Direct registry downloads now report bytes. When the size is unknown, a still ellipsis replaces the rotating arc and the guide shows any byte count reported. The action button shows a download percentage or an hourglass and reopens the same installation, including an Agent step running in the background.
- Plugin details pair icons with labels. Removing a plugin from an Agent keeps the server copy by default. Uninstalling from the server removes the downloaded package and its Agent copies. Removing a bundled plugin affects only this Project.
- Enlarged plugin icons and names in the list. Added dividers aligned with the names and switched to one column sooner to leave room for descriptions.
- Matched the search field to the Agents page and filled the tiles in the selected view icon.
- Added arrows where more categories lie beyond the visible tabs. The strip also supports swiping and the left and right arrow keys.
