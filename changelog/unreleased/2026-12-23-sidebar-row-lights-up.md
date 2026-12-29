# One rule for the sidebar's current row, and no search of its own beside Apps

- **Date:** 2026-12-23
- **Type:** feature
- **Scope:** `web`, `kit`, `ui`

[中文版](2026-12-23-sidebar-row-lights-up.zh.md)

**Current row.** A row under the pointer takes a weaker step of the current row's fill, a pressed one lies between the two. Conversations, apps, the navigation, the folded sidebar, the account and the Settings navigation all follow this one rule, in every theme and over the macOS window material. Secondary text in the sidebar is a little stronger, so that it stays readable.

**Apps.** The search button beside "Apps" is gone. Search, just above it, finds apps too, by their name in either language.

**For themes and the kit.** `--sidebar-accent` is now the fill of the current row instead of the hover wash. `--sidebar-muted-foreground` is new: the secondary text on the sidebar. `SidebarMenu` takes `indicator` without a value; `indicator="soft"` is gone.
