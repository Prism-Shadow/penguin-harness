# A failed request leads to what solves it

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `ui`
- **PR:** [#2517](https://github.com/Prism-Shadow/penguin-harness/pull/2517), [#2403](https://github.com/Prism-Shadow/penguin-harness/pull/2403)

[中文版](2026-12-22-failed-request-leads-to-its-fix.zh.md)

When a model request fails, its line now says what happened in one sentence, what to do in another, and its first button does it. A rejected API key said "Credentials rejected (HTTP 401)" and offered no way to the key.

## Details

- A rejected key opens the provider's settings over the conversation, where the new key goes in; Retry then sends the same message. A model with a key of its own opens in its own settings.
- No credit leads to the provider's site. A model that is unknown or not allowed, an input too long for the model, and an image it can't read lead to another model for this conversation. Fast mode on a model without it leads to the model's settings.
- Another model chosen from the failed request's line gets the message at once. After a model chosen elsewhere, the line's button is Retry.
- Too many requests, no answer, no connection, and a provider in trouble lead to Retry, after the number of attempts.
- A rate limit is never called an empty account, also where a provider, like Google, words both alike.
- An account whose quota is used up is called that, since it may have no credit left or a limit of its own.
- A model that the account may not use, or that is asked through the wrong endpoint, is not called missing.
- Somebody who may not change the key, the model's settings or the proxy is told who can, and gets a button that works for them: another model, or Retry.
- A country that a provider doesn't serve, a web page that answered in its place (a guard or a sign-in page on the way, where the failure shows that it was a page), a proxy that wants a password, a certificate that isn't accepted and a model server that isn't running are each called that, and not a key without rights or a missing internet connection. For a web page and a proxy the button opens the proxy settings.
- For an address that somebody typed, whatever a wrong address may cause leads to the model's settings.
- Where a provider answers one of these with another code than usual, its own words decide. A refused IP address isn't blamed on the key, and a request above the account's own limit isn't called too many requests. Where nobody can say for certain what happened, the line says who refused with which code, and shows the provider's own sentence, never the words of the library that read the answer.
- A provider that failed, went silent or broke off in the middle of an answer is said to have done that. Only one that couldn't be reached is called out of reach.
- Once Retry has sent the request, the line says that it was sent again.
- The buttons come together with the line. Retry came up to a second later and moved Details aside.
- In a subagent's own view, which has no such button, the line says what happened and asks for nothing.
- Details open with the same two sentences and the same button. "File an issue on GitHub" is offered only where the cause isn't known or is PenguinHarness itself, and is the main button only in the second case.
- Sending to a model without a key, or in a Project without a default model, shows a message with the button that sets it.
