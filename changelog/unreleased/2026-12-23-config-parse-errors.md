# Parse errors name the place, not the text

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `library/plugin`
- **PR:** [#2433](https://github.com/Prism-Shadow/penguin-harness/pull/2433)

[中文版](2026-12-23-config-parse-errors.zh.md)

When a Project's `.project_config.toml` or an Agent's `.vault.toml` is not valid TOML, the error says `not valid TOML (line 12, column 3)` and quotes nothing of the file.

## Details

- `parseKeyFileToml` in `packages/core/src/state/key-file-toml.ts` parses both files. The server, the CLI, the plugin loader, the preinstalled-plugin check and the backup's restore read them through it.
- The error carries no cause, so logging it whole prints nothing more.
