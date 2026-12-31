# Models answer on endpoints that only know `max_tokens`

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2584](https://github.com/Prism-Shadow/penguin-harness/pull/2584)

[中文版](2026-12-29-output-limit-field.zh.md)

Every request to a model failed on an OpenAI-compatible endpoint that refuses the field `max_completion_tokens`, or that adds a `max_tokens` of its own beside it. The request is now sent once more with the same limit as `max_tokens`, and later requests to that model use it from the start until PenguinHarness restarts. There is nothing to set.
