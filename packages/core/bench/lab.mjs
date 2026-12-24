/**
 * What a scene works with: one checkout's built core, a scripted model beside it, and a data root
 * and a Workspace of its own, all thrown away afterwards.
 *
 * The checkout under test is imported from its `dist`, by path, so one copy of the benchmark
 * measures any worktree — one whose branch has never heard of the benchmark included.
 */
import { fork } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { now, scriptPrompt } from "./scripted-model.mjs";

const PROVIDER = "bench";
const MODEL = "bench-model";

/** Runs `scripted-model.mjs` as a process of its own, so that its work is not measured as ours. */
export async function spawnScriptedModel({ keepBodies = false } = {}) {
  const script = fileURLToPath(new URL("./scripted-model.mjs", import.meta.url));
  const child = fork(script, ["--serve", ...(keepBodies ? ["--bodies"] : [])]);
  const [{ baseUrl }] = await once(child, "message");
  return {
    baseUrl,
    async take() {
      const answered = once(child, "message");
      child.send("take");
      return (await answered)[0];
    },
    close: () => child.kill(),
  };
}

/** Opens the lab on `tree` (a checkout whose packages are built), with its files under `scratch`. */
export async function openLab(tree, scratch, { keepBodies = false } = {}) {
  const imported = now();
  const core = await import(pathToFileURL(path.join(tree, "packages/core/dist/index.js")).href);
  const importMs = now() - imported;
  // The server's plugin library, so that a new Agent carries what it carries in the product: the
  // preinstalled Skills and hooks are part of what a first request waits for.
  core.useLibraryHost(path.join(tree, "packages/server"));
  const model = await spawnScriptedModel({ keepBodies });
  const root = path.join(scratch, "data");
  const workspaceDir = path.join(scratch, "workspace");
  await fs.mkdir(workspaceDir, { recursive: true });
  await fs.writeFile(path.join(workspaceDir, "note.txt"), "a line of text\n".repeat(20));
  await core.saveProjectConfig(root, core.DEFAULT_PROJECT_ID, {
    default_model: { provider: PROVIDER, model_id: MODEL },
    providers: {
      [PROVIDER]: { base_url: model.baseUrl, client_type: "openai-chat", api_key: "not-a-key" },
    },
    models: [{ provider: PROVIDER, model_id: MODEL, context_window: 1_000_000 }],
  });

  const allow = async () => "allow";
  const lab = {
    tree,
    core,
    model,
    root,
    workspaceDir,
    importMs,
    openAgent: () => core.createAgent({ root }),
    openSession: async (agent) =>
      (agent ?? (await lab.openAgent())).createSession({ workspaceDir }),
    /**
     * Runs one Task on the script and reads its stream to the end, as a host does. `onRecord` sees
     * each record; `quiescent` keeps going until background work has reported.
     */
    async run(session, steps, { onRecord, approve = allow, signal, quiescent = false } = {}) {
      const input = [core.userText(scriptPrompt(steps))];
      const options = { approve, ...(signal ? { signal } : {}) };
      const stream = quiescent
        ? session.runUntilQuiescent(input, options)
        : session.run(input, options);
      let records = 0;
      for await (const record of stream) {
        records += 1;
        onRecord?.(record);
      }
      return records;
    },
    async close() {
      model.close();
    },
  };
  return lab;
}

/** The time the harness took between two model replies: from each reply's end to the next request. */
export const gapsOf = (entries) =>
  entries.slice(1).map((entry, i) => entry.arrive - entries[i].end);

/** This process's CPU time (user + system) spent in `work`, and the wall time, both in ms. */
export async function timed(work) {
  const cpu = process.cpuUsage();
  const from = now();
  const result = await work();
  const wall = now() - from;
  const { user, system } = process.cpuUsage(cpu);
  return { result, wall, cpu: (user + system) / 1000 };
}

/** Live heap in MB, after a full collection. */
export function liveHeapMb() {
  globalThis.gc();
  globalThis.gc();
  return process.memoryUsage().heapUsed / 1e6;
}

export { now };
