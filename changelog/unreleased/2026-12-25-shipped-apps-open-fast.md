# The apps that come with PenguinHarness open without a long first wait

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `server`, `desktop`, `web`

[中文版](2026-12-25-shipped-apps-open-fast.zh.md)

The first time an app such as the Self-Evolution Workbench was opened, and again in every new Project and after every update, PenguinHarness compiled it before showing anything. On a busy computer that took up to a minute. The desktop app now brings its own apps ready to run, and an app installed from a plugin is compiled once instead of once for every Agent. An app that still takes longer than a few seconds says that its first opening does.
