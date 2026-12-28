# The context engine's loop reads in one file, every way a context closes ends in one step, and a compaction that hands off records the hand-off on its end

- **Date:** 2026-12-09
- **Type:** feature
- **Scope:** `core`, `amsp`, `web`, `trace`, `docs`
- **PR:** [#1950](https://github.com/Prism-Shadow/penguin-harness/pull/1950)
- **Breaking:** yes — an embedder's own `ContextEngineDeps.buildHandoff` is called before `compaction_end` is written

[中文版](2026-12-09-context-engine.zh.md)

The context engine was rebuilt around one core file. `packages/core/src/engine/context-engine.ts` held the whole algorithm — the Task loop, a request with its tool calls, compaction and the context's state — and the helpers beside it owned no state. A summarize compaction that completed without a full summary recorded the hand-off on its `compaction_end`: the text the next context opened with, and the path of the Trace file it closed. The Web App's compaction row showed that hand-off the moment the compaction settled.

## Engine

- `context-engine.ts` kept every state field and every state transition, and read top to bottom as the loop: a Task, one request, a compaction. A request's outcome was judged once into one next step (`commit`, `stop`, `resend`, `hand_off`, `wait`, `give_up`), which the loop that sent it carried out.
- Pure helpers moved to files of their own beside it: the composition contract (`types.ts`), what an uncommitted turn leaves to be sent again (`carry-over.ts`), the provider refusals the engine answers itself (`refusal.ts`), the reconnect ladder's arithmetic (`backoff.ts`), the compaction rules (`compaction-rules.ts`), steering input (`steering.ts`), the outputs the engine writes itself (`tool-calls.ts`), host callbacks (`host-calls.ts`), best-effort Trace writes (`trace-writes.ts`) and payload readers (`payloads.ts`). `context-engine.ts` still exported everything it exported before.
- Every way a context closes — a summary, a hand-off note where no summary could be had, a refused request's hand-off, a discard, a model switch, a stop — ended in one step, `closeContext`, which took the variant as data. The functions that had each prepared one variant around the rotation were removed.
- A request's records crossed one generator fewer on their way to the stream, a Trace write took one promise instead of two, and the merge queue dequeued in constant time.
- An LLM object whose stream threw ended its request as `fatal` with the thrown text and its `request_end`; the run ended as a failed request and held the turn for a Retry. Before, the error escaped the run, and could surface as an unhandled rejection while a tool was still running.
- A stop ended a Task that was waiting on an approval callback, a pre-tool-use hook or a user-prompt hook that never answered. A callback that rejected after the stop left nothing unhandled.
- The opening of a context opened mid-Task stayed held by the engine until a request carried it, so a consumer that stopped reading right after the compaction no longer lost it.
- A request refused over its images by an LLM object that reported `image_rejected` itself announced `retry_in_ms: 0`, the wait it actually took.
- Requests, retries, tool rounds, billing, the thinking level, image handling, hand-off files, the Trace pointer and replay behaved as before.

## The record

- `compaction_end` gained an optional `handoff: { text, trace_path? }`, written on every `completed` end that carries the error pair. `text` was the user text the next context opened with, whole: the hand-off note's `[context_summary]` block, or a model switch's `[model_switch_from]` block. `trace_path` was the closed Trace file's absolute path, absent for a Session that writes no Trace.
- The error pair alone still decided which way a compaction completed, so records written before the field read as they did, and replay did not read the field.
- The engine built the opening before it wrote `compaction_end`. The hand-off note still quoted that end's error pair: `ContextEngineDeps.buildHandoff` received the end as a second argument, and the Session placed it behind the records it read from the closing file.
- A Session fork rewrote the `handoff` of a cloned `compaction_end` to the fork's scratchpad and Trace file, as it rewrote the opening text.
- `@prismshadow/amsp` exported the `CompactionHandoff` type, and `compactionEnd()` took a `handoff` argument.

## Web App

- A compaction row that completed without a full summary took its 「交接说明」 section from `compaction_end.handoff`: the section appeared when the compaction settled, with no reload, and its Trace file was the record's.
- Traces written before the field kept showing the section from the text the next context opened with.
- The component gallery's harness Session recorded the hand-off on its two degraded ends.
- The docs' AMSP records page listed the field.

## Compatibility

- An embedder that constructs `ContextEngine` itself and supplies `buildHandoff` must take the closing `compaction_end` from the callback's second argument: the callback runs before that record is written, so the Trace file does not hold it yet. Sessions created through `Agent` needed no change.
- A build older than this one ignores `handoff` and reads a Trace written with it as before. Nothing on disk needed migrating.
- Traces written before `handoff` are covered in [the batch's backward-compatibility note](2026-12-08-backward-compatibility.md) (section 3).
