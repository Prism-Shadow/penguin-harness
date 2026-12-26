# A Project config file that is not valid TOML is named, with the line

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `core`, `project`, `plugin`, `session`, `web`, `docs`

[中文版](2026-12-22-project-config-unreadable.zh.md)

One syntax error in a Project's `.project_config.toml` stopped the whole Web App: every page stayed on grey placeholders, for the other Projects too, and the CLI printed "Internal server error". The Web App now opens, names the file and the line across the top of the page and offers Retry. The CLI prints the same place.

## Details

- `GET /api/projects` lists such a Project with `configFault`, and the other Projects as before.
- Requests that need a setting from the file return `500` `project_config_unreadable`, with the file, line, column and reason in `details`.
- After Retry finds the file mended, the open page reads its data again. An open conversation and a running app stay as they are, and so does a page with changes you haven't saved. A server started while the file was broken has skipped the Project's plugins and loads them at its next start.
- The error no longer prints the lines around the place, since they may hold an API key. This includes `penguin config` and the server's log.
