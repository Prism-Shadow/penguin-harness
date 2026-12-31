/**
 * Internal SDK interface contracts, split by which side of `context_engine` needs them:
 * `./llm.ts` (the model request), `./environment.ts` (tool execution and the environment's
 * management plane), and `./shared.ts` (the vocabulary both genuinely need). Beside them,
 * `./history-elision.ts` is the one rule a server and the Web App share for folding a history
 * record's bulky values, `./record-unsaved.ts` the mark of a record the disk refused, and
 * `./tool-request.ts` with `./visible-text.ts` how the Web App and the CLI show a call to the
 * person who approves it (none of them is an engine contract; they live here because this is the
 * subpath the Web App may import at run time). This barrel is the published
 * `@prismshadow/penguin-core/interfaces` entry and re-exports them all, so every existing import
 * path keeps working.
 *
 * `context_engine` only handles AMSP records: the content crossing all three boundaries is
 * records and nothing else. What crosses alongside them is the **control plane** —
 * `signal`, `thinkingLevel`, the `approve` callback, the LLM's `LLMOutcome` return value, and
 * the in-process mark on a tool call closed early (`markInterruptedToolCall`) — deliberately
 * not message-shaped, because none of it is conversation content.
 * Protocol conversion and concrete implementations are each interface's own responsibility.
 *
 * Human is not an "interface/class with methods" but the SDK's input/output boundary itself:
 * output is streamed by `Session.run()` as an async generator, and input is delivered via
 * `run`'s `RunOptions` — approvals are requested one at a time through the injected `approve`
 * callback, and interruption goes through `signal`. Hence no Human interface is defined here.
 *
 * Docs: packages/docs/content/interfaces.{zh,en}.md (site path /docs/interfaces) explains each
 * contract and its extension seams — keep the page in sync when changing signatures here.
 */
export type * from "./shared.js";
export * from "./llm.js";
export * from "./environment.js";
export * from "./history-elision.js";
export * from "./record-unsaved.js";
export * from "./tool-request.js";
export * from "./visible-text.js";
