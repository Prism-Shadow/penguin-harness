#!/usr/bin/env node
/**
 * A stand-in for `codex exec --json` in the evaluation cell tests. It reads the prompt from
 * stdin, writes one workspace file, and emits the JSONL events the adapter parses. Modes:
 *
 * - `ok` (default): thread.started + item.completed + turn.completed, exit 0.
 * - `event-msg`: thread.started + event_msg agent message + turn.completed, exit 0.
 * - `no-output`: thread.started + turn.completed without an agent message, exit 0.
 * - `sleep`: thread.started, wait `MOCK_EVAL_SLEEP_MS`, then turn.completed, exit 0.
 * - `fail`: thread.started, then exit 2.
 * - `hang`: thread.started, then stays alive until killed.
 * - `no-thread`: unrelated lines, exit 0.
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import readline from "node:readline";

const work = process.argv[2] ?? process.cwd();
const prompt = await new Promise((resolve) => {
  let text = "";
  const rl = readline.createInterface({ input: process.stdin });
  rl.on("line", (line) => {
    text += `${line}\n`;
  });
  rl.on("close", () => resolve(text));
});

const mode = process.env.MOCK_EVAL_MODE ?? "ok";
const emit = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);

if (mode === "no-thread") {
  emit({ type: "noise", prompt_bytes: Buffer.byteLength(prompt) });
  process.exit(0);
}

writeFileSync(path.join(work, "out.txt"), `prompt bytes: ${Buffer.byteLength(prompt)}\n`);
emit({ type: "thread.started", thread_id: "thr_mock" });
if (mode === "event-msg") {
  emit({ type: "event_msg", payload: { type: "agent_message", message: "event final answer" } });
} else if (mode !== "no-output") {
  emit({ type: "item.completed", item: { type: "agent_message", text: "mock final answer" } });
}

if (mode === "hang") {
  setInterval(() => undefined, 1_000);
} else if (mode === "sleep") {
  await new Promise((resolve) =>
    setTimeout(resolve, Number(process.env.MOCK_EVAL_SLEEP_MS ?? 100)),
  );
  emit({ type: "turn.completed", usage: { input_tokens: 1, output_tokens: 1 } });
  process.exit(0);
} else if (mode === "fail") {
  emit({ type: "error", message: "model failure" });
  process.exit(2);
} else {
  emit({ type: "turn.completed", usage: { input_tokens: 1, output_tokens: 1 } });
  process.exit(0);
}
