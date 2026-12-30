# The Cost Center answers first

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `observability`

[中文版](2026-12-25-cost-center-one-answer.zh.md)

The Cost Center opens with one figure, what the chosen time cost, over one chart of it and a list of what cost most.

## Details

- Beside the figure stands how it compares with the time before: "20% more than the 7 days before". A week that is still running is held against the same part of the week before.
- While a model has no price, the page shows Tokens instead of dashes, names the model and links to that model's price field. The reason used to stand in a footnote at the end of the page.
- One chart takes the place of four. Two switches say what it counts (cost, Tokens or requests) and how it is split: by Agent, by model, and for Tokens by kind. With requests, the success rate is drawn too.
- The chart shows every day of the range, also those without use. How wide a bar is goes by the number of bars and no longer by the room: 24 hours in a wide window are fuller than before, 14 days on a phone thinner.
- Under it, Agents or models stand in order of cost, with their requests, success rate and Tokens. A line marks where those begin that the chart draws together as "others".
- Requests to tools that no conversation asked for, such as those of a plugin's own page, have a row of their own among the Agents, so the rows add up to the figure on top.
- As the sidebar folds, the figures, the switches and the chart keep their height, and the figures their size.
- When the filters hide all use, one button clears them. A project that was never used says so.
- Errors appear only when there are any.
- "All time" is gone from the top: it was the chosen range under another name.
- `GET /api/projects/:projectId/usage`: each entry of `byAgentSeries` and `byModelSeries` also has `tokens`, `cost` and `hasUncosted`, and `summary` has `before`, the span before the range.
- The amounts beside the chart are shown whole, however small or large they are and at every text size, also in an organization's Finance. "$0.00125" used to lose its first character.
