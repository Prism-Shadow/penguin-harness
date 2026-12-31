# A request that is being retried stays one line

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `core`, `web`
- **PR:** [#2517](https://github.com/Prism-Shadow/penguin-harness/pull/2517), [#2404](https://github.com/Prism-Shadow/penguin-harness/pull/2404)

[中文版](2026-12-22-one-retry-card.zh.md)

While a model request is being retried, its line says "Retrying" from the first failure to the last, with the count of attempts changing in place. It switched between "Retrying" and "Retried" with every attempt, and its two buttons came and went.

## Details

- Retry now is held while an attempt is running, when there is no wait to skip; Stop retrying works throughout.
- One layer retries. The provider's SDK sent each failed attempt up to twice more on its own (Gemini's four times); the count is now the number of requests.
- A provider that says when to come back (`Retry-After`) is not asked sooner, and the line says so. If it asks for more than ten minutes, the run ends at once.
- A page opened during the wait counts what is left of it. A long wait is counted in minutes, and the next attempt doesn't move the text around the line.
- The most attempts a request may get is no longer given as "of 10": when nothing at all comes back, the app gives up after six.
