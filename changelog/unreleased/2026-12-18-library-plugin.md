# Load built-in libraries from their package entry points

- **Date:** 2026-12-18
- **Type:** refactor
- **Scope:** `library`, `server`
- **PR:** [#2425](https://github.com/Prism-Shadow/penguin-harness/pull/2425)

[Chinese](2026-12-18-library-plugin.zh.md)

Moved 21 built-in libraries, including Setting, Db and Workspace, to independently packaged plugins. The server loads each plugin from its package’s default ESM export. The same package can also expose named imports. A separate `./plugin` entry is no longer needed.

For example, `DbModule` uses the SQLite connection opened by the host and applies the schemas contributed to it. Loading Db as a plugin does not create another database.
