# `@prismshadow/penguin-ui` exposes compound primitives and named icons, and the web call sites move onto them while preserving visual appearance

- **Date:** 2026-12-01
- **Type:** feature
- **Scope:** `ui`, `web`, `library`, `plugins`, `docs`
- **PR:** [#2015](https://github.com/Prism-Shadow/penguin-harness/pull/2015)

[中文版](2026-12-01-standardize-ui-primitives-api.zh.md)

`@prismshadow/penguin-ui` added `@prismshadow/penguin-ui/primitives`, `@prismshadow/penguin-ui/icons`, and semantic token aliases over `--ui-*`, and the Web App, domain web halves, and plugin web surfaces migrated their dialogs, alert dialogs, dropdown menus, alerts, cards, tabs, labels, and JSX icons to the compound API while preserving visual appearance across all four built-in themes, token classes, and legacy root exports.

## Details

- Added `@prismshadow/penguin-ui/primitives` with compound `Dialog*`, `AlertDialog*`, `DropdownMenu*`, `Card*`, `Alert*`, `Tabs*`, `Table*`, `Button`, `IconButton`, `Label`, `Separator`, form controls, feedback primitives, and `cn()`, delegating to the existing token classes, theme hooks (`ui-frame`, `ui-glass`, `ui-scrim`, `ui-edge`), Esc-layer stack, focus trap, and viewport portal positioning.
- Added `@prismshadow/penguin-ui/icons` with typed named icon components backed by `GlyphIcon` and the `ICONS` registry across all four theme sets, keeping all existing root exports on `@prismshadow/penguin-ui` intact.
- Bridged semantic CSS custom properties (`--background`, `--foreground`, `--card`, `--popover`, `--primary`, `--secondary`, `--muted`, `--destructive`, `--border`, `--input`, `--ring`) and their Tailwind theme utilities onto the `--ui-*` token contract in `packages/ui/src/theme.css`.
- Exposed `@prismshadow/penguin-ui/primitives` and `@prismshadow/penguin-ui/icons` in the Workbench TSX runtime, standalone `.d.ts` bundle, `.harness/README.md` guidance, and precompiled Workbench utility stylesheet, and updated the `skills` documentation page plus the `penguin-plugin`, `web-design`, and `penguin-harness-frontend` skills.
- Migrated UI call sites and primitive imports across `packages/ui/src/components`, `packages/web`, `library/*/src/web`, and `plugins/*/src/web` onto the compound primitives and named icons, added `scripts/verify-ui-migration.mjs`, and extended the `hooks`, `deslop`, `form-commit-guard`, `control-size`, `consequential-confirms`, `disclosure-anchor`, `notice-chart-hooks`, `no-native-title`, and `todo-notice` static checks.
