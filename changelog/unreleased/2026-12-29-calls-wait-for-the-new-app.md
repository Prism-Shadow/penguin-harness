# Pages opened while a plugin is switched on or off load in full

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `server`
- **PR:** [#2584](https://github.com/Prism-Shadow/penguin-harness/pull/2584)

[中文版](2026-12-29-calls-wait-for-the-new-app.zh.md)

Installing or removing a plugin's server module restarts the server's modules, which takes a second or more. A page opened in that moment got errors and kept them until it was reloaded. Its requests are now answered as soon as the modules run again. One that has waited for 10 seconds fails as before.
