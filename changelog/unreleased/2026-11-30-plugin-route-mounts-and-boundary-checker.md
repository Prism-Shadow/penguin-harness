# Plugins take their route groups from the host, and a checker pins the plugin boundary

- **Date:** 2026-11-30
- **Type:** refactor
- **Scope:** `server`, `plugins`, `scripts`
- **PR:** [#2002](https://github.com/Prism-Shadow/penguin-harness/pull/2002)

[中文版](2026-11-30-plugin-route-mounts-and-boundary-checker.zh.md)

A plugin that serves HTTP now binds a mount instead of building its own route group: the host creates every group with its own copy of Hono and hands it to the plugin through `RouteMount` (from the published face `@prismshadow/penguin-server/plugin`), so a plugin's bundle carries no Hono and no `library/*` packages. A contribution whose code half is still a bare Hono app mounts as before, with its errors handed to the App's handler. The face also gains the machine and settings vocabulary the browser plugin used to import from the library packages directly.

A new checker (`scripts/check-plugin-boundary.mjs`, wired into CI as `check:plugin-boundary`) enforces the same boundary as a blacklist with capability-owner exemptions: no direct `hono` value imports in a plugin, no private `library/*` value imports, no cross-plugin imports, no server internals beyond the official `/api` and `/plugin` faces, and no direct `resources.claim()`. `--check-libraries` audits cross-package value imports across `library/*` against a ratchet baseline that only shrinks; `plugins/*` stands at zero.

## Details

- The face grows `RouteGroup` and `RouteMount` — the host's router and the mount that fills it — and the values `readResourceLimit`, `DEFAULT_BROWSER_LIMIT`, `BROWSER_EXTENSIONS_KEY` and `BrowserExtensionsRepo`. Each computes from the arguments it is given, so a copy inside a plugin's bundle cannot split state.
- The four built-in plugins that serve HTTP (`browser-automation`, `multimodal-tools`, `storage`, `task-manager`) bind mounts; the browser plugin reads the resource-limit and browser-extension helpers through the face.
- The baseline (`scripts/plugin-boundary-baseline.json`) records the library cross-import edges the repository carries today (54 pairs / 215 value imports) and zero plugin violations.
