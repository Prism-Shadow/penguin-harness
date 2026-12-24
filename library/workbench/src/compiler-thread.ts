/**
 * The compiler on a thread of its own (./compile-worker.ts), started when something has to be
 * compiled and ended once nothing has been for a while: its memory is the compiler and every
 * declaration it parsed. Jobs run one after another, in the order they were asked for.
 */
import { Worker } from "node:worker_threads";
import type { IfaceTable } from "@prismshadow/penguin-core/kernel";
import type { BuildJob, BuildOutput, buildWorkbench } from "./build.js";
import { UI_RUNTIME_DIR, type WebFiles } from "./ui-runtime.js";

/** The thread's file, beside the server's bundle or in a push's assets. */
export const COMPILE_WORKER_FILE = "workbench-compile-worker.mjs";

export type ThreadJob = BuildJob;
export interface ThreadData {
  /** The compiler's entry file. */
  compiler: string;
  platform: IfaceTable & { hash?: string };
  keys: Parameters<typeof buildWorkbench>[2];
}
export type ThreadAnswer =
  { ready: true } | { id: number; output: BuildOutput } | { id: number; error: string };

/** The thread did not come up: nothing was compiled, and another way may still. */
export class ThreadUnavailable extends Error {}

const IDLE_MS = 60_000;

interface Waiting {
  resolve(output: BuildOutput): void;
  reject(err: Error): void;
}

export class CompilerThread {
  private worker: Worker | null = null;
  private readonly waiting = new Map<number, Waiting>();
  private idle: NodeJS.Timeout | null = null;
  private next = 0;
  private closed = false;

  constructor(
    private readonly file: string,
    private readonly data: () => ThreadData,
    private readonly idleMs = IDLE_MS,
  ) {}

  run(job: ThreadJob): Promise<BuildOutput> {
    if (this.closed) return Promise.reject(new Error("the server is stopping"));
    if (this.idle !== null) clearTimeout(this.idle);
    this.idle = null;
    const id = this.next++;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      try {
        this.worker ??= this.start();
        this.worker.postMessage({ id, job: { ...job, web: pageRuntimeOf(job.web) } });
      } catch (err) {
        this.waiting.delete(id);
        reject(new ThreadUnavailable(err instanceof Error ? err.message : String(err)));
      }
    });
  }

  /** Ends the thread at once; what it was compiling fails. */
  close(): void {
    this.closed = true;
    this.end(new Error("the server is stopping"));
  }

  private start(): Worker {
    const worker = new Worker(this.file, { workerData: this.data(), name: "workbench-compiler" });
    // It never keeps the server from ending.
    worker.unref();
    let ready = false;
    worker.on("message", (answer: ThreadAnswer) => {
      if ("ready" in answer) {
        ready = true;
        return;
      }
      const waiting = this.waiting.get(answer.id);
      this.waiting.delete(answer.id);
      if (this.waiting.size === 0 && this.worker === worker) this.rest();
      if ("output" in answer) waiting?.resolve(answer.output);
      else waiting?.reject(new Error(answer.error));
    });
    const gone = (why: string) => {
      if (this.worker !== worker) return;
      this.end(
        ready
          ? new Error(`the compiler stopped before it was done: ${why}`)
          : new ThreadUnavailable(why),
      );
    };
    worker.on("error", (err: unknown) => gone(err instanceof Error ? err.message : String(err)));
    worker.on("exit", (code) => gone(`it ended with ${code}`));
    return worker;
  }

  private rest(): void {
    this.idle = setTimeout(() => this.end(null), this.idleMs);
    this.idle.unref();
  }

  private end(err: Error | null): void {
    if (this.idle !== null) clearTimeout(this.idle);
    this.idle = null;
    const { worker } = this;
    this.worker = null;
    void worker?.terminate();
    const failed = [...this.waiting.values()];
    this.waiting.clear();
    for (const { reject } of failed) reject(err ?? new Error("the compiler was ended"));
  }
}

/** Of a pushed Web App held in memory, the page runtime alone: the rest is not the compiler's to read. */
function pageRuntimeOf(web: WebFiles): WebFiles {
  if (web.kind === "dir") return web;
  const files = [...web.files].filter(([name]) => name.startsWith(`${UI_RUNTIME_DIR}/`));
  return { kind: "mem", files: new Map(files) };
}
