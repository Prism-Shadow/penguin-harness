# Penguin Go's DeepSeek models are priced on the platform's off-peak schedule

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `server`, `web`, `library/model`, `library/project`, `library/observability`, `library/db`
- **PR:** [#2205](https://github.com/Prism-Shadow/penguin-harness/pull/2205)
- **Issue:** [#2195](https://github.com/Prism-Shadow/penguin-harness/issues/2195)

[中文版](2026-12-14-penguin-go-off-peak-sync.zh.md)

Penguin Go's catalog sends a peak/off-peak schedule with its DeepSeek models (half price outside Beijing weekday 09:00–12:00 and 14:00–18:00). Connecting Penguin Go and **Sync models** now store that schedule beside the platform's list price and promotion, in a new web.db table `model_off_peak`, and refresh or clear it on every sync. A row with a stored schedule is priced on it: the Cost Center, session costs, the Trace panel and company budgets split its usage by the hour each request ran, and its card on the Models page shows the off-peak saving. Before, the list price a sync wrote was the catalog's only to six decimals, so the catalog's schedule stopped applying and every request was priced at the peak rate. A save that changes a row's price drops its schedule along with its promotion, and **Restore defaults** clears the group's schedules until the next sync. A Project connected to Penguin Go before this change gets its DeepSeek schedules once as the App starts; see [backward compatibility](2026-12-14-backward-compatibility.md).

**Sync models** for Penguin Go also names the built-in Penguin Go models the table lacks that the platform's catalog does not list, such as Nano Banana 2.1, and points to **Add new models**, which adds them. The **Add new models** button in the Models page header now stays while built-in models are waiting to be added, even after the notice under the title is dismissed.

The built-in Penguin Go row for Gemini 4 Argon now records the platform's list price, $0.20 cached input, $4 input and $20 output per million Tokens (Google's standard rates, the introductory half price having ended on 2026-11-30), so a Project created or restored before its first sync is priced as Penguin Go charges.
