# An Agent's page keeps to its width in large text, and sizes stop at 999.9

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `agent`, `web`, `kit`, `storage`, `backup`

[中文版](2026-12-24-large-text-agent-page.zh.md)

With large text in a narrow window, the **Author** field on an Agent's page was wider than the page, and **Replace from file…** ran out of its card. The field now ends with the fields above it, and the button takes a line of its own where the card has no room beside **Export…**.

Sizes no longer reach four figures: what read "1000.5 MB" now reads "1 GB".
