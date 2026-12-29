# A request that is being retried stays one line

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `core`, `web`
- **PR:** [#2517](https://github.com/Prism-Shadow/penguin-harness/pull/2517), [#2404](https://github.com/Prism-Shadow/penguin-harness/pull/2404)

[中文版](2026-12-22-one-retry-card.zh.md)

While a model request is being retried, its line says "Retrying" from the first failure to the last, with the count of attempts changing in place. It switched between "Retrying" and "Retried" with every attempt, and its two buttons came and went.

## Details

- Retry now and Stop retrying stay where they are. Retry now can't be pressed while an attempt is running, when there is no wait to skip; Stop retrying works throughout.
- The sentence says what happened in plain words, then the attempt it is at. The HTTP status and the provider's own message are in Details.
- One layer retries. The provider's SDK sent each failed attempt up to twice more on its own (Gemini's four times), so six attempts could be 18 requests or 30; the count is now the number of requests.
- A provider that says when to come back (`Retry-After`) is not asked sooner, and the sentence says that it asks to wait and for how long. If it asks for more than ten minutes, the run ends at once and says so. A page opened during the wait counts what is left of it.
- "Retried" stays only as the record of a request that went through again, without a spinner.
- The card keeps the height of its longest sentence so far, so the next attempt doesn't move the text around it. A long wait is counted in minutes.
- The countdown no longer replaces the attempt's number when both read the same.
- The most attempts a request may get is no longer given as "of 10": when nothing at all comes back, the app gives up after six.
