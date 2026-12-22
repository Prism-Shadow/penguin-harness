/**
 * A pair of stdio pipes stands in for the installed DeepSeek Harness process.
 *
 * - Discovery exposes only CUA. A missing native provider fails discovery with a useful reason.
 * - DSH can ask the person locally. The Agent cannot see or answer the prompt.
 * - Cancellation, shutdown or a broken prompt never forwards a late approval.
 * - A damaged protocol stream closes the profile without leaking its contents.
 */
import { EventEmitter, once } from "node:events";
import { PassThrough } from "node:stream";
import { expect, it } from "vitest";
import { bridge } from "../mcp/transport.mjs";

const run = {
  id: 1,
  method: "tools/call",
  params: { name: "cua_run_code", arguments: { code: "inspect(7)" } },
};
const ask = { id: 1, method: "elicitation/create", params: { message: "Access Calendar?" } };
const allow = { action: "accept", content: { decision: "Allow for this session" } };
const cancel = { method: "notifications/cancelled", params: { requestId: 1 } };

function setup(promptDecision: (params: unknown, signal: AbortSignal) => Promise<object>) {
  const input = new PassThrough();
  const output = new PassThrough();
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  });
  child.stdin.on("finish", () => child.emit("close"));
  const shutdown = new AbortController();
  const done = bridge({ child, promptDecision, input, output, signal: shutdown.signal });

  function endpoint(writer: PassThrough, reader: PassThrough) {
    const messages: unknown[] = [];
    reader.on("data", (bytes) => messages.push(JSON.parse(bytes.toString())));
    return {
      messages,
      send: (message: object) =>
        writer.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n"),
    };
  }
  return {
    host: endpoint(input, output),
    dsh: endpoint(child.stdout, child.stdin),
    input,
    child,
    shutdown,
    done,
  };
}

it("advertises local forms, keeps only CUA tools and diagnoses a missing provider", async () => {
  const { host, dsh, input, done } = setup(async () => allow);
  host.send({
    id: 0,
    method: "initialize",
    params: { protocolVersion: "2025-11-25", capabilities: {} },
  });
  expect(dsh.messages).toMatchObject([
    { params: { protocolVersion: "2025-11-25", capabilities: { elicitation: { form: {} } } } },
  ]);
  dsh.send({ id: 0, result: { serverInfo: { name: "dsh-cua" } } });
  host.send({ method: "notifications/initialized" });
  host.send({ id: 1, method: "tools/list" });
  const tools = ["cua_get_api_reference", "cua_run_code", "cua_reset"].map((name) => ({ name }));
  dsh.send({ id: 1, result: { tools: [...tools, { name: "shell" }] } });
  expect(host.messages.at(-1)).toMatchObject({ id: 1, result: { tools } });
  host.send({ id: 2, method: "tools/call", params: { name: "shell" } });
  expect(host.messages.at(-1)).toMatchObject({ id: 2, error: { code: -32602 } });
  expect(dsh.messages).toHaveLength(3);
  host.send({ id: 3, method: "tools/list" });
  dsh.send({ id: 3, result: { tools: [{ name: "cua_reset" }] } });
  expect(host.messages.at(-1)).toMatchObject({
    id: 3,
    error: { message: expect.stringContaining("cua_run_code") },
  });
  input.end();
  await done;
});

it("only the desktop can answer DSH even when both peers use the same request ID", async () => {
  let question: unknown;
  const { host, dsh, input, child, done } = setup(async (params) => {
    question = params;
    return { action: "decline" };
  });
  host.send(run);
  dsh.send(ask);
  host.send({ id: 1, result: allow });
  expect(dsh.messages).toMatchObject([run]);
  await once(child.stdin, "data");
  expect(question).toEqual(ask.params);
  expect(dsh.messages).toMatchObject([run, { id: 1, result: { action: "decline" } }]);
  expect(host.messages).toEqual([]);
  const result = { content: [{ type: "text", text: "Denied" }], isError: true };
  dsh.send({ id: 1, result });
  expect(host.messages).toMatchObject([{ id: 1, result }]);
  host.send({ ...run, id: "second" });
  const shot = { content: [{ type: "image", mimeType: "image/png", data: "aW1n" }] };
  dsh.send({ id: "second", result: shot });
  expect(host.messages.at(-1)).toMatchObject({ id: "second", result: shot });
  input.end();
  await done;
});

it("an unsolicited prompt cannot trigger a grant, but one during a program can", async () => {
  const { host, dsh, input, child, done } = setup(async () => allow);
  dsh.send({ ...ask, id: 0 });
  host.send(run);
  dsh.send(ask);
  await once(child.stdin, "data");
  expect(dsh.messages).toMatchObject([
    { id: 0, result: { action: "cancel" } },
    run,
    { id: 1, result: allow },
  ]);
  input.end();
  await done;
});

it("cancelling a queued program keeps the active program's question open", async () => {
  const { host, dsh, input, child, done } = setup(async () => allow);
  host.send(run);
  host.send({ ...run, id: 2 });
  dsh.send(ask);
  host.send({ ...cancel, params: { requestId: 2 } });
  await once(child.stdin, "data");
  expect(dsh.messages.at(-1)).toMatchObject({ id: 1, result: allow });
  input.end();
  await done;
});

it.each(["host", "dsh", "shutdown"] as const)(
  "a %s cancellation cannot forward late consent",
  async (side) => {
    let answer!: (response: object) => void;
    const decision = new Promise<object>((resolve) => {
      answer = resolve;
    });
    let prompt: AbortSignal | undefined;
    const { host, dsh, shutdown, input, done } = setup((_, signal) => {
      prompt = signal;
      return decision;
    });
    host.send(run);
    dsh.send(ask);
    if (side === "shutdown") shutdown.abort();
    else if (side === "host") host.send(cancel);
    else dsh.send(cancel);
    expect(prompt?.aborted).toBe(true);
    answer(allow);
    input.end();
    await done;
    expect(dsh.messages).toMatchObject(side === "host" ? [run, cancel] : [run]);
  },
);

it("a broken local prompt cancels the request and bad stdout closes DSH without echoing it", async () => {
  const { host, dsh, child, done } = setup(async () => {
    throw new Error("prompt unavailable");
  });
  host.send(run);
  dsh.send(ask);
  await once(child.stdin, "data");
  expect(dsh.messages).toMatchObject([run, { id: 1, result: { action: "cancel" } }]);
  child.stdout.write("private data\n");
  await expect(done).rejects.toThrow(/^Invalid MCP message on the DSH connection\.$/);
  expect(child.stdin.writableEnded).toBe(true);
  expect(host.messages).toEqual([]);
});
