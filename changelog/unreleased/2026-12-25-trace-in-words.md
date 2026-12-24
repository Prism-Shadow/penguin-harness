# The Trace panel says what happened in words

- **Date:** 2026-12-25
- **Type:** feat
- **Scope:** `library/trace`, `packages/kit`

[中文版](2026-12-25-trace-in-words.zh.md)

Each step of a turn in the Trace panel now has a name in your language, such as "Model reply" or "Run command", in place of a raw record name in a pill. A tool call, the decision on it and its output are one row with how long the call ran, and so are a model request, its tokens and its end. The icons take the colors of the timeline above. The recorded names, such as `tool_call`, are in the opened step. A turn's numbers stand in one place under its timeline, each with its name, and a closed turn shows what was asked, its cost and its time.
