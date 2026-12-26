# Hovering a card in the App Center costs less graphics time

- **Date:** 2026-12-23
- **Type:** perf
- **Scope:** `kit`, `web`

[中文版](2026-12-23-app-icon-shadow.zh.md)

The soft shadow inside each app icon was blurred again every time the card under it changed colour. It is now drawn as part of the icon and looks the same; sweeping the pointer over twenty cards takes about half the graphics time. The shadow also falls straight down again: it had been two units to the right.
