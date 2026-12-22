# A failed request leads to what solves it

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `ui`

[中文版](2026-12-22-failed-request-leads-to-its-fix.zh.md)

When a model request fails, its line now says what happened in one sentence, what to do in another, and its first button does it. A rejected API key said "Credentials rejected (HTTP 401)" and offered no way to the key.

## Details

- A rejected key opens the provider's settings over the conversation, where the new key goes in; Retry then sends the same message. A model with a key of its own opens in its own settings, and so does the page for a member who can't change keys.
- No credit leads to the provider's account page. A model that is unknown or not allowed, an input too long for the model, and an image it can't read lead to another model for this conversation. Fast mode on a model without it leads to the model's settings.
- Another model chosen from the failed request's line gets the message at once. After a model chosen elsewhere, the line's button is Retry.
- Too many requests, no answer, no connection, and a provider in trouble lead to Retry, after the number of attempts.
- Where a provider answers one of these with another code than usual, its own words decide.
- A provider that failed, went silent or broke off in the middle of an answer is said to have done that. Only one that couldn't be reached is called out of reach.
- Details open with the same two sentences and the same button. "File an issue on GitHub" is offered only where PenguinHarness may be at fault, and is the main button only where it is.
- Sending to a model without a key, or in a Project without a default model, shows a message with the button that sets it.
