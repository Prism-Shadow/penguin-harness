/**
 * A reply a stop hook wrote in the model's place (see StopHookResult.reply), played through the
 * loop like the model's own: an LLM object that has its answers ready. The first request brings
 * the calls, which go through approval and run as any call does; the next one brings the text.
 * Everything that reads a Session's records — hosts, the Trace, a resume — therefore meets an
 * ordinary turn, only without `token_usage`. The model's history receives it too, the calls as
 * notes that they were not its own (see llm/hook-calls.ts).
 * Docs: /docs/agent-loop § "Stop hooks".
 */
import { assistantText, partialText, partialToolCall, toolCall } from "@prismshadow/amsp/records";
import type { AmspRecord, TextPayload, ToolCallPayload } from "@prismshadow/amsp/records";
import type {
  GenerativeModelParameters,
  LLMInterface,
  LLMOutcome,
  ScriptedReply,
} from "../interfaces/index.js";
import { hookCallId } from "../llm/hook-calls.js";

export class ScriptedLLM implements LLMInterface {
  readonly withholdsThinking = true;
  /** What each request still to come answers. */
  private readonly answers: AmspRecord[][];

  constructor(
    reply: ScriptedReply,
    private readonly model: LLMInterface,
  ) {
    const calls = (reply.calls ?? []).map((call) =>
      toolCall({
        name: call.name,
        arguments: JSON.stringify(call.arguments),
        toolCallId: hookCallId(),
      }),
    );
    this.answers = [calls, reply.text ? [assistantText(reply.text)] : []].filter(
      (records) => records.length > 0,
    );
  }

  /** The requests still to play. */
  get left(): number {
    return this.answers.length;
  }

  async *streamGenerate({
    newMessages,
    signal,
  }: GenerativeModelParameters): AsyncGenerator<AmspRecord, LLMOutcome> {
    if (signal?.aborted) return { status: "aborted" };
    const answer = this.answers.shift() ?? [];
    for (const record of answer) {
      yield* partialsOf(record);
      yield record;
    }
    this.model.appendTurn?.(newMessages, answer);
    return { status: "completed" };
  }
}

/** A complete record as it would have streamed, for the readers that render the stream alone. */
function* partialsOf(record: AmspRecord): Generator<AmspRecord> {
  const payload = record.payload as TextPayload | ToolCallPayload;
  if (payload.type === "text") {
    yield partialText("start");
    yield partialText("delta", payload.text);
    yield partialText("stop");
    return;
  }
  const { name, tool_call_id: toolCallId } = payload;
  yield partialToolCall({ eventType: "start", name, toolCallId });
  yield partialToolCall({ eventType: "delta", name, toolCallId, arguments: payload.arguments });
  yield partialToolCall({ eventType: "stop", name, toolCallId });
}
