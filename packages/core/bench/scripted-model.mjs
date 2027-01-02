/**
 * A provider whose every reply is written in the prompt: the model side of the runtime benchmark.
 *
 * It speaks the Chat Completions stream over real HTTP, so a run goes through the whole path — the
 * MMSP client, core's LLM object, the engine, the tools — and only the thinking is missing. It is a
 * process of its own: its work is never counted as the harness's, and its clock (CLOCK_MONOTONIC,
 * `process.hrtime`) is the one the benchmarked process reads, so "the reply ended here, the next
 * request arrived there" is one subtraction.
 *
 * It keeps no conversation. A user message carries the script (`scriptPrompt`), and the reply to a
 * request is the step whose index is the number of assistant messages behind the latest one. A
 * subagent's prompt is a script of its own, so any number of Sessions run at once without a word
 * about them here.
 *
 * A script is a list of steps, one per model reply; `{ repeat, step }` stands for the same step
 * many times. A step is a list of parts, streamed in order:
 *
 *   { text: n, size }                    n text deltas of `size` characters, `PACE` a millisecond
 *   { think: n, size }                   n reasoning deltas
 *   { call, args, deltas, count }        `count` tool calls, each one's arguments in `deltas` pieces;
 *                                        "{i}", "{turn}" and "{process}" (the id of the
 *                                        background command named last) are filled in
 *   { wait: ms }                         silence
 *   { hang: true }                       silence until the client goes away
 *   { fail: status }                     an HTTP error, when it is the first part
 *
 * A request past the script's end is answered with a short text, which ends the Task; so is one that
 * offers no tools, which is the harness asking for a title.
 */
import { createServer } from "node:http";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";

const BEGIN = "@@script ";
const END = " @@end";
/**
 * Deltas a millisecond of a long stream: a dozen fast models at once. It is a pace, and not as fast
 * as the socket takes them, because a reader that has fallen behind finds hundreds of events in one
 * read, and the OpenAI SDK's splitter copies the rest of the read for each: a cost no real stream
 * has, which would drown everything else.
 */
const PACE = 10;

/**
 * The user text that makes the model follow `steps`. The script is not on the first line, which is
 * what the harness quotes when it reports on a subagent.
 */
export const scriptPrompt = (steps) => `Follow the script.\n${BEGIN}${JSON.stringify(steps)}${END}`;

export const now = () => Number(process.hrtime.bigint()) / 1e6;

const textOf = (content) =>
  typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.map((part) => part.text ?? "").join("")
      : "";

/** The step this request is answered with, read off its messages. */
function stepOf(messages) {
  let turn = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const { role, content } = messages[i];
    if (role === "assistant") turn += 1;
    if (role !== "user") continue;
    const text = textOf(content);
    const from = text.indexOf(BEGIN);
    const to = text.lastIndexOf(END);
    if (from < 0 || to < from) continue;
    const script = text.slice(from + BEGIN.length, to);
    let index = turn;
    for (const entry of JSON.parse(script)) {
      const times = entry.repeat ?? 1;
      if (index < times) return { script, turn, parts: entry.step ?? entry };
      index -= times;
    }
    return { script, turn, parts: null };
  }
  return { script: null, turn, parts: null };
}

const fill = (value, vars) =>
  typeof value === "string"
    ? value.replace(/\{(i|turn|process)\}/g, (_, name) => String(vars[name]))
    : value;

/** The background command the conversation named last: what a model answers with when it polls. */
const lastProcess = (messages) =>
  messages
    .filter((message) => message.role === "tool")
    .map((message) => textOf(message.content).match(/proc-[0-9a-f]{8}/)?.[0])
    .findLast(Boolean) ?? "none";

const chunk = (delta, more = {}) =>
  `data: ${JSON.stringify({
    id: "chatcmpl-bench",
    object: "chat.completion.chunk",
    created: 0,
    model: "bench-model",
    choices: [{ index: 0, delta, finish_reason: null }],
    ...more,
  })}\n\n`;

/** Writes `count` events, each a write of its own, at `PACE`. */
async function writeDeltas(res, count, eventAt) {
  const start = now();
  for (let sent = 0; sent < count && !res.closed;) {
    const due = Math.min(count, Math.ceil((now() - start) * PACE) + 1);
    // After a stall, no more than a few milliseconds' worth at once.
    for (const until = Math.min(due, sent + 4 * PACE); sent < until; sent++)
      res.write(eventAt(sent));
    await sleep(1);
  }
}

async function reply(req, res, body, log) {
  const { script, turn, parts } = body.tools?.length
    ? stepOf(body.messages)
    : { script: null, turn: 0, parts: null };
  const entry = { ...log.open, script, turn, marks: [] };
  log.entries.push(entry);
  const steps = parts ?? [{ text: 1, size: 4 }];
  if (steps[0]?.fail) {
    res.writeHead(steps[0].fail, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: { message: "scripted failure", type: "server_error" } }));
    entry.end = now();
    return;
  }
  res.writeHead(200, { "content-type": "text/event-stream" });
  const running = lastProcess(body.messages);
  let calls = 0;
  let output = 0;
  for (const part of steps) {
    if (res.closed) return;
    entry.marks.push(now());
    if (part.wait !== undefined) await sleep(part.wait);
    else if (part.hang) {
      res.write(chunk({ role: "assistant", content: "" }));
      await once(res, "close");
      return;
    } else if (part.text !== undefined || part.think !== undefined) {
      const count = part.text ?? part.think;
      const text = "word ".repeat(200).slice(0, part.size ?? 4);
      const event = chunk(part.text ? { content: text } : { reasoning_content: text });
      output += count;
      await writeDeltas(res, count, () => event);
    } else if (part.call !== undefined) {
      for (let i = 0; i < (part.count ?? 1); i++) {
        const index = calls++;
        const filled = Object.entries(part.args ?? {}).map(([key, value]) => [
          key,
          fill(value, { i, turn, process: running }),
        ]);
        const args = JSON.stringify(Object.fromEntries(filled));
        const deltas = Math.min(part.deltas ?? 1, args.length);
        const size = Math.ceil(args.length / deltas);
        const id = `call_${turn}_${index}`;
        const call = { index, id, type: "function", function: { name: part.call, arguments: "" } };
        res.write(chunk({ tool_calls: [call] }));
        const pieceAt = (n) => args.slice(n * size, (n + 1) * size);
        const eventAt = (n) =>
          chunk({ tool_calls: [{ index, function: { arguments: pieceAt(n) } }] });
        if (deltas === 1) res.write(eventAt(0));
        else await writeDeltas(res, Math.ceil(args.length / size), eventAt);
        output += deltas;
      }
    }
  }
  entry.last = now();
  const usage = { prompt_tokens: Math.ceil(log.open.bytes / 4), completion_tokens: output };
  usage.total_tokens = usage.prompt_tokens + usage.completion_tokens;
  const finish_reason = calls > 0 ? "tool_calls" : "stop";
  res.write(chunk({}, { choices: [{ index: 0, delta: {}, finish_reason }] }));
  res.end(`${chunk({}, { choices: [], usage })}data: [DONE]\n\n`);
  entry.end = now();
}

/**
 * Starts the server on a free loopback port. `take()` hands over what was recorded since the last
 * call: one entry per request — `script` and `turn` (what it was answered by), `arrive` (its
 * headers), `body` (its last byte), `marks` (each part's start), `last` (the last part written),
 * `end` (the reply closed) — the connections opened and, with `keepBodies`, each request's body.
 */
export async function startScriptedModel({ keepBodies = false } = {}) {
  let entries = [];
  let connections = 0;
  let bodies = [];
  const server = createServer((req, res) => {
    const open = { arrive: now() };
    const chunks = [];
    req.on("data", (data) => chunks.push(data));
    req.on("end", () => {
      open.body = now();
      const raw = Buffer.concat(chunks);
      open.bytes = raw.length;
      if (keepBodies) bodies.push(raw.toString("utf8"));
      reply(req, res, JSON.parse(raw.toString("utf8")), { open, entries }).catch((err) => {
        res.destroy(err);
      });
    });
  });
  server.on("connection", (socket) => {
    connections += 1;
    socket.setNoDelay(true);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
    take() {
      const taken = { entries, connections, bodies };
      entries = [];
      connections = 0;
      bodies = [];
      return taken;
    },
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}

// As a child process (see `spawnScriptedModel`): the base URL is the first message; "take" asks for
// the log.
if (process.argv[2] === "--serve") {
  const model = await startScriptedModel({ keepBodies: process.argv[3] === "--bodies" });
  process.on("message", (message) => {
    if (message === "take") process.send(model.take());
  });
  process.on("disconnect", () => process.exit(0));
  process.send({ baseUrl: model.baseUrl });
}
