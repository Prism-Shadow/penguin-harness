# On the API tab, Allow once answers the call it stands on

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`, `library/agent`

[中文版](2026-12-23-try-it-answers-its-card.zh.md)

In Try it on an Agent's API tab, two subagents can ask for approval at the same time. With a model provider that gives calls no ids of their own, both questions could carry the same id. **Allow once** on the first call then allowed the second one, the first question stayed open, and the run waited until it was stopped. Each answer now goes to the call its button stands on, and the other call keeps its buttons.
