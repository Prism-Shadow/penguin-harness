# A plugin or Skill that could not be read for a moment comes back by itself

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`

[中文版](2026-12-23-unread-package-comes-back.zh.md)

An installed plugin that could not be read once, for example while the server was short of file handles, stayed missing from the plugin library until its files changed or the server restarted. It is now read again with the next question. The same holds for an Agent's Skills, hook packages and their icons.
