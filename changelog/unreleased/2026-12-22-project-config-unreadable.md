# One Project config file that is not valid TOML no longer hides every Project

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `core`, `http`, `observability`, `platform`, `project`, `plugin`, `session`, `docs`
- **PR:** [#2584](https://github.com/Prism-Shadow/penguin-harness/pull/2584)

[中文版](2026-12-22-project-config-unreadable.zh.md)

One syntax error in a Project's `.project_config.toml` made the whole Project list fail with "Internal server error", for the other Projects too. The list now answers with all of them. What needs a setting from the broken file says which file and line to mend, in the Web App and the CLI.

## Details

- `GET /api/projects` lists such a Project with `configFault`, and the other Projects as before.
- Requests that need a setting from the file return `500` `project_config_unreadable`, with the file, line, column and reason in `details`.
- The error no longer prints the lines around the place, since they may hold an API key. This includes `penguin config`. The plugin loader's own line in the server's log still does.
