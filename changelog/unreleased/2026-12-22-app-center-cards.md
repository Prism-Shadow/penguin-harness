# App Center's names stay on their cards, big folders scroll, and the cards show at once

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `library/workbench`, `kit`

[中文版](2026-12-22-app-center-cards.zh.md)

A long app name takes two lines and is then cut with an ellipsis. It no longer runs past its card or under the warning mark, and hovering the card shows the whole name. App Center shows its cards at once when it is opened again, and opening it and dragging a card take less work per frame.

## Details

- A folder with many apps scrolls inside the window with its name in place, and on a phone its panel stays within the screen.
- Resting, hovered and pressed cards look clearly different. A card let go of after a drag no longer stays pressed.
- Dropping on the line between two cards lands there. Empty space marks the end after the last card.
- Opening an app no longer moves the cards while the page fades out.
- The arrow keys, Home and End walk the cards.
- Apps whose names differ in a number are listed in counting order.
- App icons and folder previews grow with the text size.
- The cards under "All apps" keep the section's distance from its line, and the page stays centred beside its scrollbar.
- The tooltip of a menu button closes when its menu opens.
- In the kit, `DestinationCard` takes a `hint`, `DestinationGrid` shows a cut name whole and handles the arrow keys (`moveFocusInGrid` does it for other grids), and `AppIcon` sizes follow the text size.
- Where a card has no room for "1 update", as on a phone at the largest text size or in a folder, it shows the number alone. The words used to be cut.
