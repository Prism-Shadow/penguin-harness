# Thinking-level pickers list only the levels each model tells apart

- **Date:** 2026-12-13
- **Type:** feature
- **Scope:** `web`, `cli`, `server`, `core`
- **PR:** [#2187](https://github.com/Prism-Shadow/penguin-harness/pull/2187)

[中文版](2026-12-13-per-model-thinking-levels.zh.md)

Every thinking-level picker that applies to a model now offers that model's own levels, as MMSP derives them from what the model's client actually sends: the composer (new chat and conversation), the Project's new-chat defaults, an Agent's API settings, an employee's **Set thinking level** and the workbench page SDK. Levels that send the same thing upstream are listed once, and `none` is listed only where it turns thinking off, so it always reads **off**; a stored `none` on a model that cannot turn thinking off shows as the lowest level it runs as. A model that can only turn thinking off or on reads **Off** / **On**; a model with fewer than two levels shows no picker. Custom models get their levels from their id and protocol. The Agent settings page, which no model is bound to, keeps `low` through `max`.

- A stored level the model does not list displays as the level it applies as there; showing it rewrites nothing, and picking any level, the displayed one included, writes that level.
- Every stored thinking setting holds an explicit level, and there is no "unset" choice: a new Agent is written with its Project's new-chat level (else the default model's own default); a new conversation stores the level it starts at as it applies on its model; the Project's new-chat default preselects the default model's own default and stores it on **Save**; the Agent API settings store a level with every write and lose their **Reset**. Switching a conversation to a model that does not list its level stores the level it runs as there. A request with nothing stored sends the model's own default level; there is no built-in `medium` any more. Levels stored before are written out once (see [data compatibility](2026-12-14-backward-compatibility.md)).
- The model settings dialog gains **Thinking levels** under **Details**: turn derived levels off to keep them out of that model's pickers (at least two stay on). It is stored as an optional `thinking_levels` on the model's entry and never changes a request; **Restore defaults** clears it and machines receive it with the entry.
- A Chat Completions model sends a thinking level only once opted in: a preset row where MMSP verified its endpoint, a model you add by ticking at least two levels under **Thinking levels** (it starts with none ticked). Until then no stored level goes out for it, the title requests, connection tests and plugin requests included, and its `request_begin` records none.
- `GET /models` rows carry `thinking` (`derived`, `levels`, `appliesAs`, `defaultLevel`, `optIn`, `withheld`) and the row's own `thinkingLevels`; `PUT /models` takes `thinkingLevels`.
- `none` is accepted as the Project's new-chat default and by `penguin run` / `chat --thinking` and `/thinking`. Bare `/thinking` lists the conversation's model's levels, and a level the model does not list is answered with the level it applies as.
- The workbench page SDK's `getChatThinkingOptions(model)` takes an optional model and answers with that model's levels; AI Slides asks it for the model each thinking control acts on.
