# Browser tests walk the chat robot and the web chores

- **Date:** 2026-12-28
- **Type:** process
- **Scope:** `web`, `landing`, `tooling`
- **PR:** [#2581](https://github.com/Prism-Shadow/penguin-harness/pull/2581)

[中文版](2026-12-28-scenario-journeys.zh.md)

Added two end-to-end browser tests, each walking one scenario in English and Chinese, from the first click to the scheduled task that repeats it.

## Details

- `journey-chat-robot.spec.mjs` connects a Feishu bot to a conversation, sends it a picture with a request, and checks that the chat receives the words, the drawing and the file; a daily task then makes the bot write first. Feishu is a local server speaking the platform's wire format.
- `journey-web-operations.spec.mjs` pairs the PenguinHarness Browser extension in a Chromium of its own, signs in on the practice shop, and has the Agent count the orders and submit the daily report; a daily task repeats it after an order was added.
- The steps of both are in `packages/web/e2e/walks`, one function per step a person takes, so they can also run with a real model.
- Two practice pages for anybody who follows the steps: a small shop at `penguin.ooo/practice/shop/`, which keeps its data in the visitor's browser, and the picture `penguin.ooo/practice/house.png`.
- The mock model of the browser tests also answers the OpenAI Images API, and the runner builds the extension and the CLI, also with `SKIP_BUILD=1`.
