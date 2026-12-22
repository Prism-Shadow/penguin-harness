# A request that is being retried stays one line

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`

[中文版](2026-12-22-one-retry-card.zh.md)

While a model request is being retried, its line says "Retrying" from the first failure to the last, with the count of attempts changing in place. It switched between "Retrying" and "Retried" with every attempt, and its two buttons came and went.

## Details

- Retry now and Stop retrying stay where they are. Retry now can't be pressed while an attempt is running, when there is no wait to skip; Stop retrying works throughout.
- The sentence says what happened in plain words, then the attempt it is at. The HTTP status and the provider's own message are in Details.
- "Retried" stays only as the record of a request that went through again, without a spinner.
- The countdown no longer replaces the attempt's number when both read the same.
- The most attempts a request may get is no longer given as "of 10": when nothing at all comes back, the app gives up after six.
