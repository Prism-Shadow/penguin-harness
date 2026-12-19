# Set up DeepSeek chat, voice and web tools on connection

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `library/model`, `library/project`, `server`, `web`
- **PR:** [#2320](https://github.com/Prism-Shadow/penguin-harness/pull/2320)

[中文版](2026-12-18-deepseek-connect.zh.md)

Connecting Penguin Go or TokenDance now sets the default chat model to `deepseek-flash` or `deepseek-flash-latest`, respectively, when the Project has no default. Penguin keeps a default in the same group and asks before switching from another group.

The same setup fills unassigned speech recognition, speech synthesis, web search and page reading slots with available DeepSeek models from the connected group.
