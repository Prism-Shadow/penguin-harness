# The Electron testing plugin can be installed

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `plugins`, `server`, `cli`, `desktop`

[中文版](2026-12-24-electron-testing-in-library.zh.md)

Electron Testing was shown in the desktop app, but installing it on an agent did nothing. It is now in the plugin library of the desktop app, the server and the CLI, and installing it adds its Skill. No agent has it by default. Its description says that it needs the PenguinHarness source code and Playwright.

The server and the CLI carry this plugin from now on: about 270 KB more to download and 1.1 MB on disk. Playwright is not included.
