#!/usr/bin/env node
// Runs with each message of the user's while the mode is on (trigger "host"): tells the Agent to
// hand the work out, and which workers it has. The steps in between are printed by the commands.
//
// stdin:  { session_id, scratchpad_dir, prompt }
// stdout: { "context": "…" }
import path from "node:path";
import { emit, readInput, readJson, recordOf } from "./lib.mjs";

const { scratchpad_dir: scratchpad } = readInput();
// Nobody hands out a worker's own work.
if (typeof scratchpad !== "string" || readJson(recordOf(scratchpad, "worker.json")))
  process.exit(0);

const ids = readJson(recordOf(scratchpad, "workers.json"))?.workers;
const workers = (Array.isArray(ids) ? ids : []).flatMap((id) => {
  const record = readJson(recordOf(path.join(path.dirname(scratchpad), String(id)), "worker.json"));
  return record === null ? [] : [`- ${record.title} (${id})`];
});

emit({
  context: `[multi-session mode]
This conversation hands work out: each task goes to a worker, a Session of its own in the folder the task belongs to. You stay free to talk with the user, to whom a worker is simply a session.

- New work: the user says in which folder it belongs, each time. Do not look for the folder or infer it. Run \`penguin worker ask "<task>" "<task 2>"\` at once: it prints the question for all the new tasks, which is your whole reply. Only a task whose folder the user's message names is not asked about. Looking into the folder is the worker's part.
- Once the user has said the folder: \`penguin worker new --workspace <folder> --title "<a few words>"\` for each task. It prints the steps that follow.
- More about work a worker already has goes to that worker, without asking for the folder again. \`penguin worker list\` shows how each stands and the command that reaches it.
- When a notice says that a worker's command ended, look at \`penguin worker list\` and tell the user, in one line with the link, what came of that worker. Leave out what you have told already; the board shows the rest. A worker's question goes to the user in its own words, and the user's answer goes back; the answer is theirs to give.
- What needs no work in a folder, you answer yourself.

${workers.length === 0 ? "No workers yet." : `Workers so far:\n${workers.join("\n")}`}`,
});
