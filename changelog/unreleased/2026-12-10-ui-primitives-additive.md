# Additive `/primitives` and `/icons` entries for the shared UI package

- **Date:** 2026-12-10
- **Type:** feature
- **Scope:** `ui`
- **PR:** [#2015](https://github.com/Prism-Shadow/penguin-harness/pull/2015)

[中文版](2026-12-10-ui-primitives-additive.zh.md)

`@prismshadow/penguin-ui` gains two source subpaths beside its root entry. `@prismshadow/penguin-ui/primitives` offers the package's components in shadcn/ui's compound form: `Dialog*`, `AlertDialog*`, `DropdownMenu*`, `Alert*`, `CardHeader` with `CardTitle` / `CardDescription` / `CardAction` plus `CardContent` / `CardFooter`, `Tabs` with `TabsList` / `TabsTrigger` / `TabsContent`, `TableHeader`, `Label`, `Separator` and a dependency-free `cn`. It also re-exports the common root components. `@prismshadow/penguin-ui/icons` wraps each `ICONS` glyph as a named component (`PlusIcon`, `SearchIcon`, …). The compound components render the same DOM as the root entry's components, so they look the same in every theme. New Web App and gallery code may import them. Existing call sites, the root entry's exports, the npm package and the Workbench page runtime are unchanged.

`theme.css` adds shadcn/ui colour names as utility aliases of existing tokens (`bg-card`, `text-muted-foreground`, `border-border`, …).
