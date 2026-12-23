# Parse errors name the place, not the text

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `library/plugin`, `library/agent`
- **PR:** [#2433](https://github.com/Prism-Shadow/penguin-harness/pull/2433)

[中文版](2026-12-23-config-parse-errors.zh.md)

When a Project's `.project_config.toml`, an Agent's `.vault.toml` or an Agent's `system_config.yaml` cannot be parsed, the error gives the line and column, such as `not valid TOML (line 12, column 3)`, and quotes nothing of the file.

## Details

- `parseKeyFileToml` in `packages/core/src/state/key-file.ts` parses the two TOML files. The server, the CLI, the plugin loader, the preinstalled-plugin check and the backup's restore read them through it.
- `parseSystemConfigYaml` beside it parses `system_config.yaml`. The YAML parser's warnings, which quote lines too, are no longer printed.
- The error carries no cause, so logging it whole prints nothing more.
