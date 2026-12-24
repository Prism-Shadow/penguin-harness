# The Trace panel says what happened in words

- **Date:** 2026-12-25
- **Type:** feat
- **Scope:** `library/trace`, `packages/kit`

[中文版](2026-12-25-trace-in-words.zh.md)

Each step of a turn in the Trace panel now has a name in your language, such as "Model reply" or "Run command", in place of a raw record name in a pill. A tool call, the decision on it and its output are one row with how long the call ran, and so are a model request, its tokens and its end. The icons take the colors of the timeline above. The recorded names, such as `tool_call`, are in the opened step. A turn's numbers stand in one place under its timeline, each with its name, and a closed turn shows what was asked, its cost and its time.

A step that failed, was stopped or refused, waits for approval or still runs says so on its row, with an icon and a word. Every opened step holds its entries as they were recorded.

## Details

- `TraceIcon` has `kind` (1 to 7), `TraceCollapsibleTrigger` has `matched`, and `TimelineBar` has the variant `range`, so a screen no longer draws these over the parts.
- A turn that was cut off when PenguinHarness stopped no longer counts the time until the next start.
