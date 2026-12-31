# A failed request leads to what solves it

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `ui`
- **PR:** [#2517](https://github.com/Prism-Shadow/penguin-harness/pull/2517), [#2403](https://github.com/Prism-Shadow/penguin-harness/pull/2403)

[中文版](2026-12-22-failed-request-leads-to-its-fix.zh.md)

When a model request fails, its line now says what happened in one sentence, what to do in another, and its first button does it. A rejected API key said "Credentials rejected (HTTP 401)" and offered no way to the key.

## Details

- A rejected key opens the provider's settings over the conversation; a model with a key of its own opens in its own settings. No credit or quota leads to the provider's site, and a web page or a proxy in the way to the proxy settings. For an address that somebody typed, whatever a wrong address may cause leads to the model's settings.
- A model that is unknown or not allowed, an input too long and an image it can't read lead to another model. One chosen from the line gets the message at once.
- Too many requests, no answer, no connection and a provider in trouble are told apart, and lead to Retry. A rate limit is never called an empty account.
- Where nobody can say for certain what happened, the line says who refused with which code, and shows the provider's own sentence.
- Somebody who may not change the key, the model's settings or the proxy is told who can, and gets a button that works for them.
- The buttons come together with the line, and the line says when its request was sent again. Details open with the same sentences and button; filing an issue is offered only where the cause isn't known or is PenguinHarness itself.
- Sending to a model without a key, or in a Project without a default model, shows a message with the button that sets it.
