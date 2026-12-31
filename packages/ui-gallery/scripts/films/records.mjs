/** The agent's side of a scene, as the records the app reads off its stream (AMSP). */

const model = (payload) => ({ timestamp: "", type: "model_msg", payload });
const event = (payload) => ({ timestamp: "", type: "event_msg", payload });

export const user = (text) => model({ type: "text", role: "user", text });
export const assistant = (text) => model({ type: "text", role: "assistant", text });
export const thinking = (text) => model({ type: "thinking", role: "assistant", thinking: text });
export const call = (id, name, args) =>
  model({
    type: "tool_call",
    role: "assistant",
    name,
    arguments: JSON.stringify(args),
    tool_call_id: id,
  });
export const output = (id, text) =>
  model({
    type: "tool_call_output",
    role: "user",
    output: text,
    tool_call_id: id,
    status: "completed",
  });
/** A command's output line by line over `ms`, then whole: `[at, records]` pairs. */
export function printed(id, lines, ms) {
  const part = (event_type, text) =>
    model({
      type: "partial_tool_call_output",
      role: "user",
      event_type,
      output: text,
      tool_call_id: id,
    });
  return [
    [0, [part("start", "")]],
    ...lines.map((line, i) => [(ms * (i + 1)) / lines.length, [part("delta", `${line}\n`)]]),
    [ms + 40, [part("stop", ""), output(id, `${lines.join("\n")}\n`)]],
  ];
}
export const begin = () => event({ type: "request_begin" });
export const end = () => event({ type: "request_end", status: "completed" });

/**
 * A history's records, one second apart, the last one just now. A call does not say when it began:
 * the app then shows no duration, and a staged step has none to show.
 */
export const past = (records, now) =>
  records.map((record, i) =>
    record.payload.type === "tool_call"
      ? record
      : { ...record, timestamp: new Date(now - (records.length - i) * 1000).toISOString() },
  );

/**
 * One or two Han characters or one word at a time, as a model's stream delivers a text; a table
 * begins with its head and rule at once, since half a head is no table yet, and a word in bold
 * comes whole.
 */
const TOKEN =
  /\*\*[^*]+\*\*|\|.*\|\n\|[ -|]+\|\n|[\u2e80-\u9fff\uff00-\uffef\u3000-\u303f]{1,2}\s*|[^\s\u2e80-\u9fff\uff00-\uffef\u3000-\u303f]+\s*|\s+/g;

/** A reply streamed evenly over `ms`: `[at, records]` pairs from the moment it opens. */
export function reply(text, ms) {
  const part = (event_type, value) =>
    model({ type: "partial_text", role: "assistant", event_type, text: value });
  const tokens = text.match(TOKEN) ?? [];
  return [
    [0, [begin(), part("start", "")]],
    ...tokens.map((token, i) => [(ms * (i + 1)) / tokens.length, [part("delta", token)]]),
    [ms + 40, [part("stop", ""), assistant(text), end()]],
  ];
}
