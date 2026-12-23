# The sidebar's current row lights up, and its Apps heading has no search of its own

- **Date:** 2026-12-23
- **Type:** feature
- **Scope:** `web`, `kit`, `ui`

[中文版](2026-12-23-sidebar-row-lights-up.zh.md)

**Current row.** The sidebar is a step darker, and the row you are on is lighter than it, in light and in dark, with a thin edge and no shadow. A row under the pointer takes a weaker step the same way, a pressed one lies between the two. It used to be the other way round in light: a dark row on a light sidebar. Conversations, apps, the navigation, the folded sidebar, the account and the Settings navigation all follow this one rule, in every theme and over the macOS window material. Secondary text in the sidebar is a little stronger, so that it stays readable on the darker ground.

**Apps.** The search button beside "Apps" is gone. Search, just above it, finds apps too, by their name in either language.

**For themes and the kit.** `--sidebar-accent` is now the light of the current row instead of the hover wash; a theme's `--ui-shell-field` has to be darker than it. `--sidebar-muted-foreground` is new: the secondary text on the sidebar. `SidebarMenu` takes `indicator` without a value; `indicator="soft"` is gone.
