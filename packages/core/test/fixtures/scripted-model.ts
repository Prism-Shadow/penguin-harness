/** Replies of the loopback MMSP server that call tools, for a test that runs a whole Session. */
import type { MmspReply } from "./mmsp-server.js";

const bucket = (text: number) => ({ text, image: 0, video: 0, audio: 0, tool: 0 });
const usage = {
  prompt_tokens: bucket(10),
  cached_tokens: bucket(0),
  response_tokens: bucket(5),
  thoughts_tokens: bucket(0),
};

/** A model's turn that calls these tools, in order. */
export function toolReply(
  ...calls: { name: string; id: string; args: Record<string, unknown> }[]
): MmspReply {
  const event = (event_type: string, content_items: unknown[], last: boolean) => ({
    role: "assistant",
    event_type,
    content_items,
    usage_metadata: last ? usage : null,
    finish_reason: last ? "tool_call" : null,
  });
  return {
    events: [
      ...calls.map(({ name, id, args }) =>
        event(
          "delta",
          [{ type: "tool_call.done", name, tool_call_id: id, arguments: JSON.stringify(args) }],
          false,
        ),
      ),
      event("stop", [], true),
    ],
  };
}
