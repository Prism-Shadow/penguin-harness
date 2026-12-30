/**
 * The thread workbenches are compiled on, so that the server goes on answering meanwhile
 * (./compiler-thread.ts starts it and speaks to it). A file of its own beside the server's bundle:
 * scripts/workbench-compiler.mjs builds it for every form the server ships in.
 *
 * It keeps the compiler and the declarations it parsed between jobs, and ends with the thread. The
 * desktop app on macOS runs it as a process, which speaks the same over its channel and ends with
 * the server.
 */
import { parentPort, Worker } from "node:worker_threads";
import { pathToFileURL } from "node:url";
import type { TypeScript } from "@prismshadow/penguin-library-http/typescript";
import { buildWorkbench, parseDeclarations } from "./build.js";
import { findHints } from "./page-hints.js";
import { installUiTypes, requireUiRuntime, type WebFiles } from "./ui-runtime.js";
import type { ThreadAnswer, ThreadData, ThreadOrder } from "./compiler-thread.js";

let data: ThreadData | null = null;
let ts: Promise<TypeScript> | null = null;

const answer = (message: ThreadAnswer) =>
  parentPort === null ? process.send!(message) : parentPort.postMessage(message);

/** Buffers arrive as plain byte arrays; the page runtime is read as Buffers. */
function asBuffers(web: WebFiles): WebFiles {
  if (web.kind === "mem") {
    for (const [name, body] of web.files) web.files.set(name, Buffer.from(body));
  }
  return web;
}

const onOrder = (order: ThreadOrder) => {
  if ("data" in order) {
    data = order.data;
    return;
  }
  if ("hints" in order) {
    const { id, hints } = order;
    answer({ taken: id });
    try {
      answer({ id, output: findHints(hints) });
    } catch (err) {
      answer({ id, error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }
  if ("pageTypes" in order) {
    const { dir, web, kit } = order.pageTypes;
    try {
      installUiTypes(dir, requireUiRuntime(asBuffers(web)), kit);
    } catch {
      // The workbench is gone, or the next compile writes them.
    }
    return;
  }
  const { compiler, platform, keys } = data!;
  ts ??= import(pathToFileURL(compiler).href).then(
    (mod: { default?: TypeScript } & TypeScript) => mod.default ?? mod,
  );
  if ("nodeTypes" in order) {
    // What goes wrong here goes wrong again, and is told, in the job that needs it.
    ts.then((loaded) => parseDeclarations(loaded, order.nodeTypes)).catch(() => undefined);
    return;
  }
  const { id, job } = order;
  ts.then(async (loaded) => {
    // Only now: the declarations asked for before it may still have been to parse.
    answer({ taken: id });
    asBuffers(job.web);
    answer({ id, output: await buildWorkbench(loaded, platform, keys, job) });
  }).catch((err: unknown) => {
    answer({ id, error: err instanceof Error ? err.message : String(err) });
  });
};
/**
 * Ends this process once the server that started it is gone. A compile holds the thread it runs on,
 * so another one looks: a server that is killed can't end the compile it was waiting for.
 */
const WATCH = `const server = require("node:worker_threads").workerData;
setInterval(() => {
  if (process.ppid !== server) process.kill(process.pid, "SIGKILL");
}, 1000);`;
if (parentPort === null) {
  new Worker(WATCH, { eval: true, workerData: Number(process.argv[2]) }).unref();
  process.on("message", (order) => onOrder(order as ThreadOrder));
  process.on("disconnect", () => process.exit(0));
} else parentPort.on("message", onOrder);
answer({ ready: true });
