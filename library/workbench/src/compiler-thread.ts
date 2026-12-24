/**
 * The compiler on a thread of its own (./compile-worker.ts), started when something has to be
 * compiled and ended once nothing has been for a while: its memory is the compiler and every
 * declaration it parsed. Jobs run one after another, in the order they were asked for. One that
 * takes the thread down with it, or never ends, fails alone; the others go on on a new thread.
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

/**
 * How long one job may take before it is given up: far above what a big first compile needs on a
 * busy machine, so that only one that never ends reaches it.
 */
const LIMIT_MS = 5 * 60_000;
/** The limit is counted in steps, so that a machine that slept in between does not use it up. */
const LIMIT_STEPS = 60;

interface Waiting {
  id: number;
  job: ThreadJob;
  resolve(output: BuildOutput): void;
  reject(err: Error): void;
}

export class CompilerThread {
  private worker: Worker | null = null;
  /** In the order they were asked for; the thread has the first alone, so only that one is lost with it. */
  private readonly jobs: Waiting[] = [];
  private idle: NodeJS.Timeout | null = null;
  private limit: NodeJS.Timeout | null = null;
  private next = 0;
  private closed = false;

  constructor(
    private readonly file: string,
    private readonly data: () => ThreadData,
    private readonly idleMs = IDLE_MS,
    private readonly limitMs = LIMIT_MS,
  ) {}

  run(job: ThreadJob): Promise<BuildOutput> {
    if (this.closed) return Promise.reject(new Error("the server is stopping"));
    return new Promise((resolve, reject) => {
      this.jobs.push({ id: this.next++, job, resolve, reject });
      if (this.jobs.length === 1) this.begin();
    });
  }

  /** Ends the thread at once; what was asked of it fails. */
  close(): void {
    this.closed = true;
    this.stop();
    this.failAll(new Error("the server is stopping"));
  }

  /** Gives the first job to the thread, started if there is none. */
  private begin(): void {
    clearTimeout(this.idle ?? undefined);
    const first = this.jobs[0];
    if (first === undefined) {
      if (this.worker === null) return;
      this.idle = setTimeout(() => this.stop(), this.idleMs);
      this.idle.unref();
      return;
    }
    const { id, job } = first;
    try {
      this.worker ??= this.start();
      this.worker.postMessage({ id, job: { ...job, web: pageRuntimeOf(job.web) } });
    } catch (err) {
      this.stop();
      this.failAll(new ThreadUnavailable(err instanceof Error ? err.message : String(err)));
      return;
    }
    let steps = 0;
    this.limit = setInterval(() => {
      if (++steps < LIMIT_STEPS) return;
      this.stop();
      this.finish()?.reject(
        new Error(
          `compiling took longer than ${Math.round(this.limitMs / 60_000)} minutes and was stopped; reload to try again`,
        ),
      );
    }, this.limitMs / LIMIT_STEPS);
    this.limit.unref();
  }

  /** Takes the first job off the thread, and the next one goes to it. */
  private finish(): Waiting | undefined {
    clearInterval(this.limit ?? undefined);
    const done = this.jobs.shift();
    this.begin();
    return done;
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
      // The answer of a job given up in the same moment is nobody's.
      if (this.worker !== worker || this.jobs[0]?.id !== answer.id) return;
      const done = this.finish();
      if ("output" in answer) done?.resolve(answer.output);
      else done?.reject(new Error(answer.error));
    });
    const gone = (why: string) => {
      if (this.worker !== worker) return;
      this.stop();
      if (ready) {
        this.finish()?.reject(
          new Error(`the compiler stopped before it was done: ${why}; reload to try again`),
        );
      } else this.failAll(new ThreadUnavailable(why));
    };
    worker.on("error", (err: unknown) => gone(err instanceof Error ? err.message : String(err)));
    worker.on("exit", (code) => gone(`it ended with ${code}`));
    return worker;
  }

  private stop(): void {
    clearTimeout(this.idle ?? undefined);
    clearInterval(this.limit ?? undefined);
    const { worker } = this;
    this.worker = null;
    void worker?.terminate();
  }

  private failAll(err: Error): void {
    for (const { reject } of this.jobs.splice(0)) reject(err);
  }
}

/** Of a pushed Web App held in memory, the page runtime alone: the rest is not the compiler's to read. */
function pageRuntimeOf(web: WebFiles): WebFiles {
  if (web.kind === "dir") return web;
  const files = [...web.files].filter(([name]) => name.startsWith(`${UI_RUNTIME_DIR}/`));
  return { kind: "mem", files: new Map(files) };
}
