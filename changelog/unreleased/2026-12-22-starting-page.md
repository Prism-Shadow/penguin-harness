# A page opened while PenguinHarness starts goes on by itself

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `server`
- **PR:** [#2353](https://github.com/Prism-Shadow/penguin-harness/pull/2353)

[中文版](2026-12-22-starting-page.zh.md)

A page opened or reloaded while the server was still starting now goes on to the asked address by itself once the server is ready. It was a white page with "penguin-server is starting" in plain type, and it stayed until the person reloaded it.

## Details

- The page is one title and one sentence, in Chinese or English by the browser's language and light or dark by the system. It asks again every two seconds and adds nothing to the browser's history.
- Only a browser that opens a page gets it. The CLI, other machines and API requests get the same short text and the same 503 as before.
