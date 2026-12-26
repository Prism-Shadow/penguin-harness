# Deciding a server-module request takes a person's sign-in

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `plugins`
- **PR:** [#2222](https://github.com/Prism-Shadow/penguin-harness/pull/2222)

[中文版](2026-12-11-plugin-module-decision-human.zh.md)

`POST /api/admin/plugin-modules/decide` now refuses the local API token with `403 human_required`, like the other admin plugin writes (server-wide uninstall, plugin settings and their actions). The token can still list the requests; enabling or stopping a server module takes the administrator's own sign-in. The Settings page is unaffected, because it uses a sign-in session.
