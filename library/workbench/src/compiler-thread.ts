/**
 * The compiler on a thread of its own (./compile-worker.ts), started when something has to be
 * compiled and ended once nothing has been for a while: its memory is the compiler and every
 * declaration it parsed. Jobs run one after another, in the order they were asked for. One that
 * takes the thread down with it, or never ends, fails alone; the others go on on a new thread.
 *
 * In the desktop app on macOS it is a process instead (./compile-worker.ts runs as either). There
 * the system ranks a window's threads and the server's main one far above any other thread of
 * theirs, so on a busy Mac a compile that someone waits for got a tenth of a processor. A thread
 * cannot ask for more; a process started with an app's policy can. Elsewhere a server's threads
 * rank alike, and a server started from a terminal is not to be overtaken by its compiler.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { Worker } from "node:worker_threads";
import type { IfaceTable } from "@prismshadow/penguin-core/kernel";
import type { BuildJob, BuildOutput, buildWorkbench } from "./build.js";
import type { HintsJob } from "./page-hints.js";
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
/** What the thread is sent: what it compiles with, once, then one job at a time, or to get ready for one. */
export type ThreadOrder =
  | { data: ThreadData }
  | { id: number; job: ThreadJob }
  | { id: number; hints: HintsJob }
  | { nodeTypes: string | null }
  | { pageTypes: { dir: string; web: WebFiles; kit: boolean } };
export type ThreadAnswer =
  | { ready: true }
  | { taken: number }
  | { id: number; output: BuildOutput | string[] }
  | { id: number; error: string };

/** The thread did not come up: nothing was compiled, and another way may still. */
export class ThreadUnavailable extends Error {}

const IDLE_MS = 60_000;

/**
 * How long one job may take before it is given up: far above what a big first compile needs on a
 * busy machine, so that only one that never ends reaches it.
 */
const LIMIT_MS = 5 * 60_000;
/** Looking for hints, which nobody waits for, may keep the next compile waiting no longer. */
const HINTS_LIMIT_MS = 20_000;
/** The limit is counted in steps, so that a machine that slept in between does not use it up. */
const LIMIT_STEPS = 60;

/** Starts a program with the policy macOS gives applications. */
const TASKPOLICY = "/usr/sbin/taskpolicy";

/**
 * Whether the compiler needs a process of its own to rank with the server it works for: only the
 * app's own server does, a utility process. The CLI runs on the same binary as plain Node.
 */
const needsProcess = (): boolean =>
  process.platform === "darwin" &&
  (process as { type?: string }).type === "utility" &&
  existsSync(TASKPOLICY);

/** The running compiler, a thread or a process. */
interface Running {
  post(order: ThreadOrder): void;
  end(): void;
}
interface Heard {
  answer(message: ThreadAnswer): void;
  gone(why: string): void;
}

function startThread(file: string, heard: Heard): Running {
  const worker = new Worker(file, { name: "workbench-compiler" });
  // It never keeps the server from ending.
  worker.unref();
  worker.on("message", heard.answer);
  worker.on("error", (err: unknown) =>
    heard.gone(err instanceof Error ? err.message : String(err)),
  );
  worker.on("exit", (code) => heard.gone(`it ended with ${code}`));
  return { post: (order) => worker.postMessage(order), end: () => void worker.terminate() };
}

function startProcess(file: string, heard: Heard): Running {
  const child = spawn(TASKPOLICY, ["-a", process.execPath, file, String(process.pid)], {
    stdio: ["ignore", "inherit", "inherit", "ipc"],
    serialization: "advanced",
    // The desktop app's binary runs a script only as Node.
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
  });
  child.unref();
  child.channel?.unref();
  child.on("message", (message) => heard.answer(message as ThreadAnswer));
  child.on("error", (err) => heard.gone(err.message));
  child.on("exit", (code, signal) => heard.gone(`it ended with ${code ?? signal}`));
  return {
    // A failed write is a process that is gone, which "exit" tells.
    post: (order) => void child.send(order, () => undefined),
    end: () => void child.kill("SIGKILL"),
  };
}

interface Waiting {
  id: number;
  /** The thread has begun with it: if it dies now, this is what it died of. */
  taken: boolean;
  /** How many threads it was given to. */
  given: number;
  limitMs: number;
  /** What is said when it took longer. */
  late: string;
  /** What it is sent, asked for when its turn comes. */
  order(): { job: ThreadJob } | { hints: HintsJob };
  resolve(output: BuildOutput | string[]): void;
  reject(err: Error): void;
}

export interface CompilerThreadOptions {
  idleMs?: number;
  limitMs?: number;
  /** Runs the file as a process ranked as an app, rather than as a thread. */
  apart?: boolean;
}

export class CompilerThread {
  private worker: Running | null = null;
  /** In the order they were asked for; the thread has the first alone, so only that one is lost with it. */
  private readonly jobs: Waiting[] = [];
  private idle: NodeJS.Timeout | null = null;
  private limit: NodeJS.Timeout | null = null;
  /** Whether the thread was asked for something that takes the compiler and its declarations. */
  private warmed = false;
  private next = 0;
  private closed = false;
  private readonly idleMs: number;
  private readonly limitMs: number;
  /** Set back where a process does not start: a thread may. */
  private apart: boolean;

  constructor(
    private readonly file: string,
    private readonly data: () => ThreadData,
    { idleMs = IDLE_MS, limitMs = LIMIT_MS, apart = needsProcess() }: CompilerThreadOptions = {},
  ) {
    this.idleMs = idleMs;
    this.limitMs = limitMs;
    this.apart = apart;
  }

  run(job: ThreadJob): Promise<BuildOutput> {
    return this.ask(
      this.limitMs,
      `compiling took longer than ${Math.round(this.limitMs / 60_000)} minutes and was stopped; reload to try again`,
      () => ({ job: { ...job, web: pageRuntimeOf(job.web) } }),
    );
  }

  /** What a page just built makes by hand that the kit has (./page-hints.ts). */
  hints(hints: HintsJob): Promise<string[]> {
    const limitMs = Math.min(this.limitMs, HINTS_LIMIT_MS);
    return this.ask(limitMs, `looking for them took longer than ${limitMs / 1000} seconds`, () => ({
      hints,
    }));
  }

  private ask<T extends BuildOutput | string[]>(
    limitMs: number,
    late: string,
    order: Waiting["order"],
  ): Promise<T> {
    if (this.closed) return Promise.reject(new Error("the server is stopping"));
    return new Promise<T>((resolve, reject) => {
      this.jobs.push({
        id: this.next++,
        taken: false,
        given: 0,
        limitMs,
        late,
        order,
        resolve: resolve as Waiting["resolve"],
        reject,
      });
      if (this.jobs.length === 1) this.begin();
    });
  }

  /** Has a thread ready for a job that is likely to come: it ends like one that has done its last. */
  warm(nodeTypes: string | null): void {
    if (this.closed || this.warmed) return;
    try {
      this.worker ??= this.start();
      this.warmed = true;
      this.worker.post({ nodeTypes });
      this.begin();
    } catch {
      // The job will find out, and say so.
      this.stop();
    }
  }

  /**
   * Has the page runtime's declarations written into a workbench's folder, after the jobs before it;
   * the component kit's with them for pages that draw with it.
   */
  givePageTypes(dir: string, web: WebFiles, kit: boolean): void {
    if (this.closed) return;
    try {
      this.worker ??= this.start();
      this.worker.post({ pageTypes: { dir, web: pageRuntimeOf(web), kit } });
      if (this.jobs.length === 0) this.begin();
    } catch {
      // The next compile writes them.
      if (this.jobs.length === 0) this.stop();
    }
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
    const { id, order, limitMs, late } = first;
    first.given++;
    try {
      this.worker ??= this.start();
      const sent = order();
      // Looking for hints needs no compiler: the next app still wants it got ready.
      if ("job" in sent) this.warmed = true;
      this.worker.post({ id, ...sent });
    } catch (err) {
      this.stop();
      this.unavailable(err instanceof Error ? err.message : String(err));
      return;
    }
    let steps = 0;
    this.limit = setInterval(() => {
      if (++steps < LIMIT_STEPS) return;
      this.stop();
      this.finish()?.reject(new Error(late));
    }, limitMs / LIMIT_STEPS);
    this.limit.unref();
  }

  /** Takes the first job off the thread, and the next one goes to it. */
  private finish(): Waiting | undefined {
    clearInterval(this.limit ?? undefined);
    const done = this.jobs.shift();
    this.begin();
    return done;
  }

  private start(): Running {
    // First: where it throws, nothing has been started that nobody holds.
    const data = this.data();
    let ready = false;
    const worker = (this.apart ? startProcess : startThread)(this.file, {
      answer: (answer) => {
        if ("ready" in answer) {
          ready = true;
          return;
        }
        const first = this.jobs[0];
        if (this.worker !== worker || first === undefined) return;
        if ("taken" in answer) {
          if (first.id === answer.taken) first.taken = true;
          return;
        }
        // The answer of a job given up in the same moment is nobody's.
        if (first.id !== answer.id) return;
        const done = this.finish();
        if ("output" in answer) done?.resolve(answer.output);
        else done?.reject(new Error(answer.error));
      },
      gone: (why) => {
        if (this.worker !== worker) return;
        this.stop();
        const first = this.jobs[0];
        // It died of what it did before: once more, then a thread that dies on its own is told.
        if (ready && first !== undefined && !first.taken && first.given < 2) this.begin();
        else if (ready) {
          this.finish()?.reject(
            new Error(`the compiler stopped before it was done: ${why}; reload to try again`),
          );
        } else this.unavailable(why);
      },
    });
    worker.post({ data });
    return worker;
  }

  /** What waits goes to a thread where a process did not start, and back to who asked where that did not. */
  private unavailable(why: string): void {
    if (this.apart) {
      this.apart = false;
      this.begin();
    } else this.failAll(new ThreadUnavailable(why));
  }

  private stop(): void {
    clearTimeout(this.idle ?? undefined);
    clearInterval(this.limit ?? undefined);
    const { worker } = this;
    this.worker = null;
    this.warmed = false;
    worker?.end();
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
