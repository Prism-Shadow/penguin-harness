# The Chrome extension's pages say again what they left out

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `browser-extension`

[中文版](2026-12-30-extension-lost-words.zh.md)

A few things were missing after the Chrome extension's popup and settings were redrawn. They are back.

- The switch that pauses all agents is in the popup whenever the pause is on, also when no server is paired. Before, a pause that was left on could not be ended there.
- While all agents are paused, the popup still says how many tabs are handed over.
- When the extension's version doesn't match a server's, the popup shows the whole sentence.
- The settings show each server's address with `http://` or `https://`, and say so when no server is paired yet.
- The settings mention that agents can also use the tabs they open in the Penguin group.
