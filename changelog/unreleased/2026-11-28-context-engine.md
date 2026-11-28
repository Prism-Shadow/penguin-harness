# The context engine was rebuilt as modules, and a compaction that hands off records the hand-off on its end

- **Date:** 2026-11-28
- **Type:** feature
- **Scope:** `core`, `amsp`, `web`, `trace`, `docs`
- **PR:** [#1950](https://github.com/Prism-Shadow/penguin-harness/pull/1950)
- **Breaking:** yes — an embedder's own `ContextEngineDeps.buildHandoff` is called before `compaction_end` is written

[中文版](2026-11-28-context-engine.zh.md)

The context engine kept every behaviour and was rebuilt as modules with one job each. A summarize compaction that completed without a full summary recorded the hand-off on its `compaction_end`: the text the next context opened with, and the path of the Trace file it closed. The Web App's compaction row showed that hand-off the moment the compaction settled, and listed the compaction's tool calls as rows beside its result.

## Engine

- `packages/core/src/engine/context-engine.ts` was split along its concerns: one request through the model (`request.ts`), a tool call's approval and execution (`tool-calls.ts`), what an unfinished turn still owes the model (`carry-over.ts`), the reconnect ladder (`reconnect.ts`), the steering queue (`steering.ts`), the Trace file a context opens (`context-trace.ts`), the compaction settings with their trigger and availability rules (`compaction-policy.ts`), a summarize compaction's requests (`compaction.ts`), a provider refusal the engine answers itself (`refusal.ts`) and the composition contract (`engine-deps.ts`). `context-engine.ts` kept the Task loop and the context's state.
- A request stopped taking a `span` flag and four retry options. The turn loop and the compaction loop each said how the request's end was recorded, which records rode the stream, and what happened to a tool call as it arrived.
- A compaction's requests returned how they ended: a summary, no summary with its error pair, or a stop. A compaction's outcome became one of `summary`, `handoff`, `aborted` and `failed`. A discard, both summarize completions and a refused request's hand-off closed the context through one step.
- Requests, retries, tool rounds, billing, the thinking level, image handling, hand-off files, the Trace pointer and replay behaved as before.

## The record

- `compaction_end` gained an optional `handoff: { text, trace_path? }`, written on every `completed` end that carries the error pair. `text` was the user text the next context opened with, whole: the hand-off note's `[context_summary]` block, or a model switch's `[model_switch_from]` block. `trace_path` was the closed Trace file's absolute path, absent for a Session that writes no Trace.
- The error pair alone still decided which way a compaction completed, so records written before the field read as they did, and replay did not read the field.
- The engine built the opening before it wrote `compaction_end`. The hand-off note still quoted that end's error pair: `ContextEngineDeps.buildHandoff` received the end as a second argument, and the Session placed it behind the records it read from the closing file.
- A Session fork rewrote the `handoff` of a cloned `compaction_end` to the fork's scratchpad and Trace file, as it rewrote the opening text.
- `@prismshadow/amsp` exported the `CompactionHandoff` type, and `compactionEnd()` took a `handoff` argument.

## Web App

- The compaction row listed each tool call the compaction made as a row of its own, at the level of 「思考」 and 「压缩结果」. The 「工作」 section that had wrapped them was removed. A call waiting for an approval showed its buttons on its own row.
- A row that completed without a full summary took its 「交接说明」 section from `compaction_end.handoff`: the section appeared when the compaction settled, with no reload, and its Trace file was the record's.
- Traces written before the field kept showing the section from the text the next context opened with.
- The component gallery's harness Session recorded the hand-off on its two degraded ends, and its model-switch compaction wrote a hand-off file in the same reply as its summary.
- The docs' AMSP records page listed the field, and the agent-loop page described the rows.

## Compatibility

- An embedder that constructs `ContextEngine` itself and supplies `buildHandoff` must take the closing `compaction_end` from the callback's second argument: the callback runs before that record is written, so the Trace file does not hold it yet. Sessions created through `Agent` needed no change.
- A build older than this one ignores `handoff` and reads a Trace written with it as before.
