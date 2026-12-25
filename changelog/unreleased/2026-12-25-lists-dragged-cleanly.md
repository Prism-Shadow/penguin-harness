# Rows in the sidebar drag as cleanly as apps

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `kit`, `web`, `web-plugin`

[中文版](2026-12-25-lists-dragged-cleanly.zh.md)

When you drag a conversation, a folder or an open app in the sidebar, or a provider in the model library, only that row is in your hand now. The other rows move aside to show where it will land, in place of the thin line. Press Esc to put it back.

While you drag a folder, the open folders fold to their names, so you can reach any place in a few rows. Their conversations come back when you let go.

A provider stays in view wherever you drop it. Dropped at the end of the ones not connected yet, it used to vanish into the folded part.

You can now drop an open app at the end of its list, too.

For plugin authors: `isOpenPageDrag` is gone from `@prismshadow/penguin-web-plugin`. The app's own rows no longer use the browser's drag and drop, so it had nothing left to tell.
