/**
 * Keep the real Penguin Go route for capability detection. The test server answers
 * the relay request in process so neither credentials nor recordings leave the suite.
 */
const network = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input.url ?? input);
  if (url.origin !== "https://go.penguin.ooo" || url.pathname !== "/api/v1/stream") {
    return network(input, init);
  }
  const request = new Request(input, init);
  const { messages } = await request.json();
  const count = messages
    .flatMap((message) => message.content_items)
    .filter((item) => item.mime_type === "audio/wav" && item.data?.startsWith("UklG")).length;
  const event = {
    role: "assistant",
    event_type: "delta",
    content_items: [{ type: "text.done", text: `Received ${count} WAV clips.` }],
    usage_metadata: null,
    finish_reason: null,
  };
  const stop = { ...event, event_type: "stop", content_items: [], finish_reason: "stop" };
  const body = [event, stop].map((item) => `data: ${JSON.stringify(item)}\n\n`).join("");
  return new Response(`${body}data: [DONE]\n\n`, {
    headers: { "content-type": "text/event-stream" },
  });
};
