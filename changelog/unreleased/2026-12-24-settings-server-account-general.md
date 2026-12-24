# The Server, Account and General pages of the next Settings

- **Date:** 2026-12-24
- **Type:** feat
- **Scope:** `library/setting`, `web`

[中文版](2026-12-24-settings-server-account-general.zh.md)

- The Server page has the proxy's address and its two switches in one card, for the app itself and for the Agents' commands.
- The speed test lists the providers by their logos once it is run, each with its result beside its name. Nothing is asked before the button is pressed, and a provider that can't be reached says so in words.
- Attachment, terminal and tab limits and the Git engine are in the Server page's Advanced fold. A link to one of them opens the fold and scrolls to it.
- The Account & users page puts company mode's two switches in one card. The General & updates page holds the language, the desktop app's options, updates, change notes and licenses.
- These pages are still hidden behind the build-time constant `VITE_NEW_SETTINGS`.
