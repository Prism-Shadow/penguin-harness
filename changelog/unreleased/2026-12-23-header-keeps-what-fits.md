# A page's header folds a button away only when there is no room for it

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `packages/kit`, `packages/web`, `library/agent`, `library/model`, `library/organization`, `plugins/task-manager`

[中文版](2026-12-23-header-keeps-what-fits.zh.md)

In a panel or a narrow window, a page's header moved its secondary buttons into the "…" menu below a set width, even where the line had room for them, for example "New group" in App Center beside a conversation. Every page's header now measures its buttons, as the window's top row already did. They stand beside the title while they all fit, else under it with the search on a line of its own, and only a button that still has no room goes into the menu. A single button stays beside a short title on a phone, too.

- The header changes its shape at most once while a panel's edge is dragged across the width it needs, and at once when the sidebar folds.
- **Kit:** `PageHeader` no longer takes `collapseBelow`. Remove the prop; there is nothing to set instead.
