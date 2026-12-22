/**
 * Do two checkouts send a provider the same bytes? What the model reads — the system prompt, the
 * tools, the wording of every result — is a contract: a word moved there is behaviour, and it
 * empties the provider's prompt cache.
 *
 *   node packages/core/bench/same-requests.mjs <checkout> <checkout>
 *
 * One scripted Task walks through every built-in tool, in the cases a model meets: a result, a
 * refusal, a wrong argument, output past the limit, a command that outlives its window, a stop by
 * the model, children that answer and children that do not exist. Each checkout runs it on a data
 * root at the same path, one after the other, and the request bodies are compared one by one, with
 * only what is random or a clock replaced (ids, times, ports). Prints the first difference and exits
 * with 1 when there is one.
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { openLab } from "./lab.mjs";
import { scriptPrompt } from "./scripted-model.mjs";

const read = (args) => ({ call: "read_file", args });
const write = (args) => ({ call: "write_file", args });
const edit = (args) => ({ call: "edit_file", args });
const run = (cmd, args = {}) => ({
  call: "exec_command",
  args: { description: "a command", cmd, ...args },
});
const input = (args) => ({ call: "input_command", args: { description: "more", ...args } });
const child = (prompt, args = {}) => ({
  call: "run_subagent",
  args: { description: "a child", prompt, ...args },
});
const DONE = [{ text: 1 }];

/** One call a turn, so that nothing depends on which of two results came first. */
const TURNS = [
  read({ file_path: "note.txt" }),
  read({ file_path: "note.txt", offset: 3, limit: 2 }),
  read({ file_path: "note.txt", offset: 900 }),
  read({ file_path: "wide.txt" }),
  read({ file_path: "long.txt" }),
  read({ file_path: "empty.txt" }),
  read({ file_path: "missing.txt" }),
  read({ file_path: "." }),
  read({ file_path: "bytes.bin" }),
  read({ file_path: "dot.png" }),
  read({}),
  read({ path: "note.txt" }),
  write({ file_path: "new/file.txt", content: "one\ntwo\nthree\n" }),
  write({ file_path: "new/file.txt", content: "one\n2\nthree\n" }),
  write({ file_path: "new/file.txt" }),
  edit({ file_path: "new/file.txt", old_string: "2", new_string: "two" }),
  edit({ file_path: "new/file.txt", old_string: "absent", new_string: "x" }),
  edit({ file_path: "new/file.txt", old_string: "t", new_string: "T" }),
  edit({ file_path: "new/file.txt", old_string: "t", new_string: "T", replace_all: true }),
  edit({ file_path: "missing.txt", old_string: "a", new_string: "b" }),
  run("echo out; echo err >&2"),
  run("true"),
  run("exit 3"),
  run("kill -TERM $$"),
  run("no-such-command"),
  run("pwd", { workdir: "new" }),
  run("pwd", { workdir: "missing" }),
  run("seq 1 200000"),
  run("yes 企鹅 | head -c 400001"),
  run("printf 'no newline'"),
  run("printf '\\033[31mred\\033[0m\\r\\n'"),
  run(""),
  { call: "exec_command", args: { command: "echo by another name", description: "alias" } },
  run("read line; echo got $line; sleep 60", { yield_time_ms: 300 }),
  input({ process_id: "{process}", chars: "hello\n", yield_time_ms: 300 }),
  input({ process_id: "{process}", kill: true }),
  input({ process_id: "{process}" }),
  input({ process_id: "no-such-process" }),
  child(scriptPrompt([[read({ file_path: "note.txt" })], [{ text: 3 }]])),
  child(""),
  child("anything", { agent_id: "no_such_agent" }),
  child("anything", { model_id: "half-a-pair" }),
  { call: "input_subagent", args: { description: "poll", subagent_id: "no-such-child" } },
  { call: "no_such_tool", args: { a: 1 } },
];
/** Two calls and a denied one, answered in call order whichever ends first. */
const TOGETHER = [run("sleep 0.3; echo slow"), read({ file_path: "note.txt" }), run("denied")];

async function writeFixtures(dir) {
  await fs.writeFile(path.join(dir, "wide.txt"), `${"w".repeat(50_000)}\n`);
  await fs.writeFile(path.join(dir, "long.txt"), "a line\n".repeat(100_000));
  await fs.writeFile(path.join(dir, "empty.txt"), "");
  await fs.writeFile(path.join(dir, "bytes.bin"), Buffer.from([0, 1, 2, 255, 254, 0, 7]));
  const png =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  await fs.writeFile(path.join(dir, "dot.png"), Buffer.from(png, "base64"));
}

const NORMAL = [
  [/session-\d{4}-\d\d-\d\d-\d\d-\d\d-\d\d-[0-9a-f]+/g, "<session>"],
  [/\d{4}-\d\d-\d\d(?:[T ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?Z?)?/g, "<time>"],
  [/\bproc-[0-9a-f]{8}/g, "<process>"],
  [/(subagent_id[ =\\"]+)[0-9a-f]{8}/g, "$1<subagent>"],
  [/127\.0\.0\.1:\d+/g, "<address>"],
];

/** Runs the Task on `tree` and prints its request bodies, one JSON string a line. */
async function record(tree, scratch) {
  const lab = await openLab(tree, scratch, { keepBodies: true });
  await writeFixtures(lab.workspaceDir);
  const session = await lab.openSession();
  const script = [...TURNS.map((part) => [part]), TOGETHER, DONE];
  await lab.run(session, script, {
    approve: async (call) => (call.payload.arguments.includes('"denied"') ? "deny" : "allow"),
  });
  const { bodies, entries } = await lab.model.take();
  const asked = entries.filter((entry) => entry.script === JSON.stringify(script)).length;
  if (asked !== script.length) {
    throw new Error(`the Task made ${asked} of its ${script.length} requests`);
  }
  await session.dispose();
  await lab.close();
  const out = bodies.map((body) =>
    NORMAL.reduce((text, [pattern, name]) => text.replace(pattern, name), body),
  );
  process.stdout.write(JSON.stringify(out), () => process.exit(0));
}

async function recorded(tree) {
  // The same path for both: it is in the prompt and in many results.
  const scratch = path.join(os.tmpdir(), `penguin-same-requests-${process.pid}`);
  await fs.mkdir(path.join(scratch, "home"), { recursive: true });
  try {
    const args = [fileURLToPath(import.meta.url), "--record", path.resolve(tree), scratch];
    const env = {
      PATH: process.env.PATH,
      LANG: "C.UTF-8",
      HOME: path.join(scratch, "home"),
      TMPDIR: scratch,
    };
    const running = spawn(process.execPath, args, { env, stdio: ["ignore", "pipe", "inherit"] });
    let out = "";
    running.stdout.setEncoding("utf8");
    running.stdout.on("data", (data) => (out += data));
    const code = await new Promise((resolve) => running.on("close", resolve));
    if (code !== 0) throw new Error(`the Task on ${tree} exited with ${code}`);
    return JSON.parse(out);
  } finally {
    await fs.rm(scratch, { recursive: true, force: true });
  }
}

const [first, second, scratch] = process.argv.slice(2);
if (first === "--record") await record(second, scratch);
else {
  const [a, b] = [await recorded(first), await recorded(second)];
  let differing = Math.abs(a.length - b.length);
  if (differing > 0) console.log(`${a.length} requests against ${b.length}`);
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] === b[i]) continue;
    differing += 1;
    let at = 0;
    while (a[i][at] === b[i][at]) at += 1;
    const around = (text) => JSON.stringify(text.slice(Math.max(0, at - 120), at + 120));
    console.log(`request ${i + 1}, character ${at}\n  - ${around(a[i])}\n  + ${around(b[i])}`);
    // A request repeats the ones before it: the first difference tells, the rest repeat it.
    break;
  }
  const bytes = a.reduce((sum, body) => sum + body.length, 0);
  console.log(differing ? "different" : `the same: ${a.length} requests, ${bytes} characters`);
  process.exitCode = differing ? 1 : 0;
}
