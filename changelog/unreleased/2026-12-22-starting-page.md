# A page opened while PenguinHarness starts goes on by itself

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `server`
- **PR:** [#2353](https://github.com/Prism-Shadow/penguin-harness/pull/2353)

[中文版](2026-12-22-starting-page.zh.md)

A page opened or reloaded while the server is still starting shows a proper page that opens the asked address as soon as the server is ready. It was a white page with "penguin-server is starting" in plain type, and it stayed until the person reloaded it.

## Details

- The page follows the app's light or dark look and its language.
- After ten seconds it says how long the start has taken, and after thirty seconds what to do.
- If the server stops answering while the page stands, the page says so and still goes on once the server is back.
- A reverse proxy that answers 502, 503 or 504 in the meantime doesn't take the page over: it stays and keeps asking.
- Only a browser that asks for a page gets this one. The CLI, other machines and every API request get the same short text and the same 503 as before.
