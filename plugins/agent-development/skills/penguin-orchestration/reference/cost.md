# Cost

Use when the user asks what they spent, who or what spent it, or how much a run cost. Reading is free and changes nothing.

```bash
penguin cost                                   # today, last 7 days, all time
penguin cost --days 7 --by agent --json        # also: --by date | model | session
penguin cost --from 2026-12-01 --to 2026-12-31 --by model --json
penguin cost --days 1 --by session --agent-id <id> --json
```

`--days 1` is today, by the server's date; `--from` and `--to` come as a pair. The report covers the whole Project unless `--agent-id` narrows it; it does not default to you.

## Read the answer

- `groups[]`: one entry per `key` (by model also `provider`) with `total` (Tokens), `requests`, `cost` in USD and `hasUncosted`.
- `summary.total` follows the dates you gave, and is all time without them. `today` and `last7d` ignore them.
- `cost: null` is not zero: no model in that row has a price. `hasUncosted: true` (a `+` in the table) means the real cost is higher. Say so, and name the model; its price is set in **App Center** › **Models**, or see `penguin-config`.
- Cost is Tokens at today's prices, so a price entered now changes earlier days too. It is an estimate: the bill is the provider's.
- A subagent counts under the conversation that started it. A search or an image made outside a conversation is in the total but under no Agent.

## Report it

Give the total first, then the two or three largest rows. The table is short enough to read yourself. For many sessions, save the JSON to a file and look only for the largest:

```bash
penguin cost --days 7 --by session --json > cost.json
```

## Limits

- No command stops an Agent at an amount of money. Only a goal takes a limit, counted in Tokens: `penguin run --goal 500k -m "<objective>"`.
- Charts, tool requests and the list of failed requests: **App Center** › **Cost Center**. Clearing the error list is there too, for the Project owner; it cannot be undone.
