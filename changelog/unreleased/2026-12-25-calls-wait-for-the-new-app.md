# Pages opened while a plugin is switched on or off load in full

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `server`, `plugin`

[中文版](2026-12-25-calls-wait-for-the-new-app.zh.md)

Installing a plugin's module, or removing it from a Project, puts the server's modules together again, which takes a second or more. A page opened in that moment got errors for what it asked and kept them until it was loaded again: the Plugins page listed plugins by their package names, such as `computer-use`, and said "the registry has no entry for it yet". What a page asks in that moment is now answered as soon as the server is ready.
