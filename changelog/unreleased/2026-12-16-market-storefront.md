# Plugin market rows and cards share one action

- **Date:** 2026-12-16
- **Type:** feature
- **Scope:** `library/plugin`, `ui`, `ui-gallery`, `web`
- **PR:** [#2279](https://github.com/Prism-Shadow/penguin-harness/pull/2279)

[中文版](2026-12-16-market-storefront.zh.md)

Moved the version below each plugin cover and placed the same Install or Open button used in the list beside it. Cards now show a placeholder until the installation state arrives and the same progress indicator as list rows during installation.

## Details

- Replaced Install and Open text with a download arrow and an up-right arrow across the market, plugin details and the install guide. Hovering or focusing a button reveals its action. The arrows fade slightly when pressed and respond instantly with reduced motion enabled.
- Enlarged plugin icons and names in the list. Added dividers aligned with the names and switched to one column sooner to leave room for descriptions.
- Matched the search field to the Agents page and filled the tiles in the selected view icon.
- Added arrows where more categories lie beyond the visible tabs. The strip also supports swiping and the left and right arrow keys.
