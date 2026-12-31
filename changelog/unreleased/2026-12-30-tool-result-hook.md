# A hook can shorten a tool's result before the model reads it

- **Date:** 2026-12-30
- **Type:** feature
- **Scope:** `core`, `amsp`, `plugin`, `session`, `web`
- **PR:** [#2595](https://github.com/Prism-Shadow/penguin-harness/pull/2595), [#2302](https://github.com/Prism-Shadow/penguin-harness/pull/2302)

[中文版](2026-12-30-tool-result-hook.zh.md)

Hook packages have a fourth hook point, `tool_result`. Its script gets a tool call and its result and may answer with the text the model reads instead, for example a test run without its passing lines. It is installed, imported, timed out and sandboxed like a `pre_tool_use` script, and a script that fails leaves the result as it was.

The Trace keeps the original and, in a `hook` event behind it, the text the model read. A resumed conversation sends that text again without running the hook. The tool's card in the Web App names the hook and can show the original.
