# Agent commands on Windows no longer run inside WSL when WSL came from the Microsoft Store

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2459](https://github.com/Prism-Shadow/penguin-harness/pull/2459)

[中文版](2026-12-23-store-wsl-bash.zh.md)

Skipped the `bash` that the Microsoft Store's WSL puts on PATH when choosing the shell for commands on Windows.

## Details

- Recognized `%LOCALAPPDATA%\Microsoft\WindowsApps\bash.exe` as the WSL launcher, like the copy in the Windows system directory. Commands go to the bundled shell or PowerShell instead of a Linux distribution with other paths and programs.
- Kept choosing a Git for Windows `bash` that comes first on PATH, and whatever `PENGUIN_SHELL` names.
