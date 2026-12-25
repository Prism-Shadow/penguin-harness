# The apps that come with PenguinHarness open without a long first wait

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `server`, `desktop`, `web`

[中文版](2026-12-25-shipped-apps-open-fast.zh.md)

The first time an app such as the Self-Evolution Workbench was opened, and again in every new Project and after every update, PenguinHarness compiled it before showing anything. On a busy computer that took up to a minute. The desktop app now brings its own apps ready to run. Any other app is still compiled at its first opening, but an update no longer has it compiled again unless the compiler itself changed. While an app opens, the page stays quiet and only explains the wait after three seconds.
