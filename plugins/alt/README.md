# Alt

Alt is a Browser-First ADE. Open a Workbench in a tab and group related tabs into a Workspace. Switch from Slides to Support and back without closing the slide editor. Reloading restores the selected tab, but an app may lose unsaved edits.

This directory groups the plugins that make up Alt. Each child is a separate package.

| Plugin | Package | Contribution |
| --- | --- | --- |
| [Workspace](workspace/) | `@penguinharness/alt` | The [Alt Workbench](workspace/workbenches/alt/) manages Workspaces and tabs. |

## Build and pack Workspace

From the repository root with workspace dependencies installed:

```sh
pnpm --filter @penguinharness/alt build
npm pack ./plugins/alt/workspace
```

The plugin declares its Workbench in [src/index.ts](workspace/src/index.ts). The build generates `ifaces.json`. Pack the plugin, not the nested Workbench directory.
