# Cost

Records what every model request used and what failed, and prices it when someone asks: the Cost Center, `penguin cost`, a Session's own figure. Setting a price is the models component's; counting Tokens in a provider's answer is MMSP's.

## Where it lives

| Path | What |
| --- | --- |
| `library/observability/src/usage-recorder.ts` | Session stream to `usage_records` rows |
| `library/observability/src/usage-service.ts` | Every question about usage: cards, groups, series, tool requests |
| `library/observability/src/error-recorder.ts` | Server errors to `error_records` rows |
| `library/observability/src/repos/` | The SQL of both tables |
| `library/observability/src/usage-routes.ts`, `cli/cost.ts`, `web/usage/` | Routes, `penguin cost`, the page |
| `packages/core/src/state/usage-cost.ts` | The price formula. The only one |
| `packages/core/src/state/pricing-table.ts` | `[models.pricing]` of a model row, read and written |
| `library/trace/src/cost.ts` | The same formula per Request of a Trace, and the off-peak tier |
| `library/project/src/platform-price-guard.ts`, `seeded-price-migration.ts` | Two compatibility pieces, each with its removal note |
| `web.db` | `usage_records`, `error_records` |

## Rules

- Store Tokens, never money. Cost is computed at query time from today's prices, so setting or changing a price changes the past too. Nothing may cache a cost as a fact.
- Price only through `usageCostUsd` / `usageCostParts`. The server, the Trace and the page's live estimate must not drift apart.
- Attribute to the pair `(provider, model_id)`. Never add up rows by `model_id` alone.
- A model without a price has an unknown cost, not zero: leave it out and set `hasUncosted`. Every surface must show that the sum is partial.
- Peak and off-peak Tokens are split by the schedule before pricing. A new query that prices goes through `tiers()`, or it bills night usage at the day price.
- Rows with a `purpose` are a plugin's tool requests. They count as requests and cost, never as Tokens (their units are the provider's), and belong to no Agent when made outside a Session.
- A subagent's row carries its own model and the Session that owns it. A failed request is a row with zero Tokens, for the success rate.
- A media price falls back to the text price; a tool call never does.
- In the error log, `unexpected` means a person has to act. A user's stop is no error. An error without a Project is shown to admins only: it can hold another user's data.
- `ErrorRecorder` never throws, drops repeats within a short window, and the table is capped. Its counts are a lower bound; do not build an exact figure on them.
- `date` is the server's local day. A column added to `usage_records` needs a migration step and must read old rows as they were meant.

## Change together

- A token bucket or modality: MMSP's usage, core's message type, `usage-modalities.ts`, a migration in `library/db`, `usage-cost.ts`, the price fields of the model dialog, docs `usage`, `models` and `configuration`.
- The usage answer: `observability.ts` (contract), `usage-service.ts`, page, CLI, the gallery's mock. The organisation's finance views and the Task Manager read costs too.
- A new tool purpose: the operation's name in the Web App's two dictionaries.

## Prove it

```sh
pnpm --filter @prismshadow/penguin-core exec vitest run test/usage-cost.test.ts
pnpm --filter @prismshadow/penguin-library-observability exec vitest run
pnpm --filter @prismshadow/penguin-library-project exec vitest run test/model-pricing-modalities.test.ts test/seeded-price-migration.test.ts
pnpm --filter @prismshadow/penguin-web exec vitest run library/observability test/usage-controls.test.ts test/usage-range.test.ts
```

The Web App's suite runs the page's tests, after `pnpm --filter @prismshadow/penguin-web gen:ifaces`.

By hand: run one short Task, then compare `penguin cost --days 1 --by session --json` with the cost under that conversation.

## Read more

Docs page `usage`; `library/model/src/model-catalog/` for the off-peak schedules; `reference/model-catalog.md` for entering a price.
