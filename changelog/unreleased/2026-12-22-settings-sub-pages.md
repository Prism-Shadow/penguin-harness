# Storage cleanups are pages of their own, and every Settings page has the same top

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `web`, `web-plugin`, `plugins`, `kit`

[中文版](2026-12-22-settings-sub-pages.zh.md)

The three storage reviews (temporary files, old chats, all chats) replaced the Storage part in place: they had no address, back left Settings, and a selection was lost on the way. Pages under a category also had a different top from the categories.

## Details

- Each review now has an address. Back, forward and a link work, and what you selected, filtered and typed is still there when you return during the session.
- Archived chats, plugin sources, module requests, plugin pages and the reviews have the top the categories have: a colour icon that plays once when you enter, and the title in the same size at the same height. The icon lines up with the title, also over a long description.
- The bar over a page under a category says where you are, with a link back to the category.
- Archived chats is listed once on Storage & backup, under **Free up space**.
- A plugin's web half can bring pages under its Settings page (`SettingsSectionCode.pages`), which open with `openSubPage` and keep their state in `kept`. What must stay in reach, such as a selection's total and Delete, goes in `foot`, under what scrolls.
