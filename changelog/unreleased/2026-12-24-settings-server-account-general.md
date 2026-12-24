# The Server, Account and General pages of the next Settings

- **Date:** 2026-12-24
- **Type:** feat
- **Scope:** `library/setting`, `web`

[中文版](2026-12-24-settings-server-account-general.zh.md)

- The Server page draws who goes through the proxy: the app itself and the Agents' commands, each with a line to the model providers that follows its switch at once.
- The speed test writes each result beside the provider it measured. Nothing is asked before the button is pressed, and a provider that can't be reached says so in words.
- Attachment, terminal and tab limits and the Git engine are in the Server page's Advanced fold. A link to one of them opens the fold and scrolls to it.
- The Account page puts company mode's two switches in one card. The General page holds the language, the desktop app's options, updates, change notes and licenses.
- These pages are still hidden behind the build-time constant `VITE_NEW_SETTINGS`.
