# The server loads only the model clients it uses

- **Date:** 2026-12-23
- **Type:** refactor
- **Scope:** `server`, `project`
- **PR:** [#2418](https://github.com/Prism-Shadow/penguin-harness/pull/2418)

[中文版](2026-12-23-default-model-client.zh.md)

The Harness requires MMSP 0.6.2, which loads a provider's client and its SDK when a model of that client type is first used, instead of loading the SDKs of OpenAI, Anthropic, Amazon Bedrock and Google at every start.

- Once the server answers, it loads the client of the default Project's default model, so the first message to that model waits for nothing. It sends no request.
- The first request to a model of another client type loads that client: 20 to 70 ms, once per server start.
- After a hot push, a client loads with the first request that needs it, the default model's included.
