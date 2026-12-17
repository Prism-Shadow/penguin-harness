# Plugins take their route groups from the host via RouteMount

- **Date:** 2026-11-30
- **Type:** refactor
- **Scope:** `server`, `plugins`
- **PR:** [#2002](https://github.com/Prism-Shadow/penguin-harness/pull/2002)

[Chinese](2026-11-30-plugin-route-mounts.zh.md)

A plugin that serves HTTP now binds a mount instead of building its own route group: the host creates every group with its own copy of Hono and hands it to the plugin through `RouteMount` (from the published face `@prismshadow/penguin-server/plugin`), so a plugin's bundle carries no Hono and no `library/*` packages. A contribution whose code half is still a bare Hono app mounts as before, with its errors handed to the App's handler. The face also gains the machine and settings vocabulary the browser plugin used to import from the library packages directly.

## Details

- The face grows `RouteGroup` and `RouteMount` — the host's router and the mount that fills it — and the values `readResourceLimit`, `DEFAULT_BROWSER_LIMIT`, `BROWSER_EXTENSIONS_KEY` and `BrowserExtensionsRepo`. Each computes from the arguments it is given, so a copy inside a plugin's bundle cannot split state.
- The four built-in plugins that serve HTTP (`browser-automation`, `multimodal-tools`, `storage`, `task-manager`) bind mounts; the browser plugin reads the resource-limit and browser-extension helpers through the face.
