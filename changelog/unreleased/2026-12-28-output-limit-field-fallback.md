# Retry with `max_tokens` when an endpoint refuses `max_completion_tokens`

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `core`

[中文版](2026-12-28-output-limit-field-fallback.zh.md)

Models on an OpenAI-compatible endpoint that refuses the output limit field `max_completion_tokens` answer again. The request is sent once more by itself, with the same limit as `max_tokens`; there is nothing to set.

## Details

- The second request follows only an HTTP 400 that says the field is unknown or unsupported, or that it can't be set together with `max_tokens` (some gateways add their own). Every other error is shown as before.
- Once the second request succeeds, later requests to the same address and model use `max_tokens` directly until the app restarts.
- If the second request fails too, its error is the one shown.
- Applies to chat, connection tests and plugins' model requests, on the OpenAI Chat, vLLM and Moonshot protocols. An endpoint that accepts `max_completion_tokens` receives the same single request as before.
