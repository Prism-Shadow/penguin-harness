/**
 * Claude refuses a request whose earlier thinking no longer stands behind what it was written
 * behind. That costs the thinking, not the conversation.
 *
 *   - Given a history with thinking, when Claude refuses it for that, then the same request goes
 *     once more without the thinking and keeps every text, call and output.
 *   - Given that second request refused too, or any other refusal, then the refusal stands.
 *
 * The provider's stream is scripted (`recordingModel`); everything else is real.
 */
import { expect, it } from "vitest";
import {
  assistantText,
  thinkingMessage,
  toolCall,
  toolCallOutput,
  userText,
} from "@prismshadow/amsp/records";
import type { LLMOutcome } from "../src/interfaces/index.js";
import { modelConfig, recordingModel } from "./helpers/prompt-cache/index.js";
import type { ScriptedReply } from "./helpers/prompt-cache/index.js";

const BOUND: ScriptedReply = {
  outcome: "rejected",
  refusal:
    "messages.1.content.0: Invalid `signature` in `thinking` block. The block is bound to a different conversation. Remove the block.",
};

/** One message on a history that holds thinking, answered by `script`. */
async function send(script: ScriptedReply[]) {
  const { model, requests } = recordingModel(modelConfig(), script);
  model.setHistory([
    userText("one"),
    thinkingMessage("weighing it", { signature: "s1" }),
    toolCall({ name: "read_file", arguments: "{}", toolCallId: "c1" }),
    toolCallOutput({ output: "the file", toolCallId: "c1", status: "completed" }),
    thinkingMessage("nothing to add", { signature: "s2" }),
    assistantText("answer one"),
  ]);
  const stream = model.streamGenerate({ newMessages: [userText("two")] });
  let outcome: LLMOutcome;
  for (;;) {
    const next = await stream.next();
    if (!next.done) continue;
    outcome = next.value;
    break;
  }
  return { outcome, sent: requests.map((request) => JSON.stringify(request.wire)) };
}

it("sends the request once more without the thinking Claude refused", async () => {
  const { outcome, sent } = await send([BOUND, { text: "answer two" }]);
  expect(outcome.status).toBe("completed");
  expect(sent).toHaveLength(2);
  expect(sent[0]).toContain("weighing it");
  expect(sent[1]).not.toContain('"thinking"');
  for (const kept of ["one", "read_file", "the file", "answer one", "two"])
    expect(sent[1]).toContain(kept);
});

it.each([
  { name: "the second refusal", script: [BOUND, BOUND], requests: 2 },
  { name: "any other refusal", script: [{ outcome: "rejected" }], requests: 1 },
] satisfies { name: string; script: ScriptedReply[]; requests: number }[])(
  "lets $name stand",
  async ({ script, requests }) => {
    const { outcome, sent } = await send(script);
    expect(outcome).toMatchObject({ status: "fatal", errorCode: "rejected" });
    expect(sent).toHaveLength(requests);
  },
);
