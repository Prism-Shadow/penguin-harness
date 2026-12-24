/**
 * The thread workbenches are compiled on, so that the server goes on answering meanwhile
 * (./compiler-thread.ts starts it and speaks to it). A file of its own beside the server's bundle:
 * scripts/workbench-compiler.mjs builds it for every form the server ships in.
 *
 * It keeps the compiler and the declarations it parsed between jobs, and ends with the thread.
 */
import { parentPort, workerData } from "node:worker_threads";
import { pathToFileURL } from "node:url";
import type { TypeScript } from "@prismshadow/penguin-library-http/typescript";
import { buildWorkbench } from "./build.js";
import type { ThreadAnswer, ThreadData, ThreadJob } from "./compiler-thread.js";

const { compiler, platform, keys } = workerData as ThreadData;
let ts: Promise<TypeScript> | null = null;

const answer = (message: ThreadAnswer) => parentPort!.postMessage(message);

parentPort!.on("message", ({ id, job }: { id: number; job: ThreadJob }) => {
  ts ??= import(pathToFileURL(compiler).href).then(
    (mod: { default?: TypeScript } & TypeScript) => mod.default ?? mod,
  );
  ts.then((loaded) => {
    // Buffers arrive as plain byte arrays; the page runtime is read as Buffers.
    const web = job.web;
    if (web.kind === "mem") {
      for (const [name, body] of web.files) web.files.set(name, Buffer.from(body));
    }
    answer({ id, output: buildWorkbench(loaded, platform, keys, job) });
  }).catch((err: unknown) => {
    answer({ id, error: err instanceof Error ? err.message : String(err) });
  });
});
answer({ ready: true });
