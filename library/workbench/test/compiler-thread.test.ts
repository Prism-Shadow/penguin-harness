/**
 * Compiling on a thread of its own (src/compiler-thread.ts), with the file the server ships.
 *
 * - Given a Workbench, when it is compiled on the thread, then it gives what compiling here gives,
 *   and a Workbench with mistakes is refused in the same words.
 * - Given a compile, then the thread that asked goes on with its other work meanwhile.
 * - Given a server that stops during a compile, then the compile ends at once and keeps nothing.
 * - Given no thread file, or one that does not start, then it is compiled here, and the log says so.
 * - Given a thread that dies at work, then that load fails, and the next one gets a new thread.
 * - Given several jobs, when one of them kills the thread or never ends, then it fails alone and
 *   says so, and the others are done on a new thread, in the order they were asked for. A thread
 *   that dies after its answer costs the next job nothing.
 * - Given a process that does not start, then a thread is taken; given a server that is killed,
 *   then the process ends, also in the middle of a compile that never would.
 * - Given a thread with nothing to do for a while, then it ends, and the next job gets another.
 * - Given a workbench without output of this server, when asked to, then a thread is got ready for
 *   it and the build uses that one; given output that is kept, or no thread, then nothing starts.
 * - Given a page made of the kit, when hints are asked for behind a build, then the build is answered
 *   first and the thread finds what is found here.
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { compilerIdentity } from "@prismshadow/penguin-library-http/typescript";
import { buildWorkbenchCompiler } from "../../../scripts/workbench-compiler.mjs";
import { buildRecordsDir, WorkbenchBuilds, type BuildsHost } from "../src/builds.js";
import { COMPILE_WORKER_FILE, CompilerThread, type ThreadJob } from "../src/compiler-thread.js";
import { findHints } from "../src/page-hints.js";
import { readFolderSource } from "../src/store.js";
import { agentWith, hostFor, index, NOTHING } from "./builds-fixture.js";

describe("the compile thread", { timeout: 120_000 }, () => {
  const made: string[] = [];
  let shipped = "";
  const open: WorkbenchBuilds[] = [];

  beforeAll(async () => {
    shipped = await fs.mkdtemp(path.join(os.tmpdir(), "workbench-thread-"));
    await buildWorkbenchCompiler(shipped);
  }, 120_000);
  afterEach(async () => {
    for (const builds of open.splice(0)) builds.close();
    for (const dir of made.splice(0)) await fs.rm(dir, { recursive: true, force: true });
  });
  afterAll(() => fs.rm(shipped, { recursive: true, force: true }));

  const worker = () => path.join(shipped, COMPILE_WORKER_FILE);

  async function bench(source: string, over: Partial<BuildsHost>) {
    const at = await agentWith(source, made);
    const builds = new WorkbenchBuilds(hostFor(at.root, over));
    open.push(builds);
    const read = (await readFolderSource(at.dir, "desk"))!;
    const build = () => builds.build(at.root, read.folder, read.source, NOTHING, true);
    return { ...at, builds, build };
  }
  const outcome = async (source: string, over: Partial<BuildsHost>) => {
    const { build } = await bench(source, over);
    return build().then(
      async (made) => ((await made.load()) as { said: string }).said,
      (err: Error) => err.message,
    );
  };

  it("finds a page's hints behind the build that was asked for first", async () => {
    const page =
      'import { Card } from "@prismshadow/penguin-kit";\nexport const App = () => <Card><button>Save</button></Card>;\n';
    const job = { pages: [{ path: "ui/app.tsx", text: page }], components: ["Button", "Card"] };
    const at = await agentWith(index("first"), made);
    const host = hostFor(at.root, {});
    const { folder, source } = (await readFolderSource(at.dir, "desk"))!;
    const thread = new CompilerThread(worker(), () => ({
      compiler: compilerIdentity(null).file,
      platform: host.platform(),
      keys: host.keys,
    }));
    const order: string[] = [];
    try {
      const built = thread
        .run({
          folder,
          source: new Map(source.map((file) => [file.rel, file.body])),
          ask: NOTHING,
          nodeTypes: null,
          web: host.web(),
          now: host.now(),
        })
        .then(
          () => order.push("built"),
          (err: Error) => order.push(err.message),
        );
      const hints = await thread.hints(job);
      order.push("hints");
      await built;
      expect(order).toEqual(["built", "hints"]);
      expect(hints).toEqual(findHints(job));
      expect(hints[0]).toMatch(/^1\. ui\/app\.tsx:2: <button> made by hand\./);
    } finally {
      thread.close();
    }
  });

  it("gives what compiling here gives, mistakes included", async () => {
    const sources = [
      index("whole"),
      `${index("typed")}export const wrong: number = "text";\n`,
      `import left from "left-pad";\n${index("import")}export { left };\n`,
      "export default {\n",
    ];
    const lines: string[] = [];
    for (const source of sources) {
      const there = await outcome(source, { thread: worker, log: (line) => lines.push(line) });
      expect(there).toBe(await outcome(source, { thread: () => null }));
    }
    expect(await outcome(sources[1]!, { thread: worker })).toMatch(/index\.ts:\d+/);
    expect(lines).toEqual([]);
  });

  it.runIf(process.platform === "darwin")("gives the same as a process", async () => {
    const lines: string[] = [];
    const host = { thread: worker, apart: true, log: (line: string) => lines.push(line) };
    expect(await outcome(index("apart"), host)).toBe("apart");
    expect(await outcome(`${index("wrong")}export const n: number = "";\n`, host)).toMatch(
      /index\.ts:\d+/,
    );
    expect(lines).toEqual([]);
  });

  it("leaves the thread that asked to its other work", async () => {
    const { build } = await bench(index("busy"), { thread: worker });
    let turns = 0;
    const other = setInterval(() => turns++, 1);
    const [here, all] = [process.threadCpuUsage(), process.cpuUsage()];
    await build();
    const spent = (used: NodeJS.CpuUsage) => used.user + used.system;
    // Processor time: on a busy machine the event loop counts the wait for its turn as work.
    const own = spent(process.threadCpuUsage(here));
    const together = spent(process.cpuUsage(all));
    clearInterval(other);
    expect(turns).toBeGreaterThan(5);
    expect(own).toBeLessThan(together / 2);
  });

  it("ends a compile with the server, and keeps nothing of it", async () => {
    const { root, builds, build } = await bench(index("cut"), { thread: worker });
    const compiling = build();
    const ended = expect(compiling).rejects.toThrow("the server is stopping");
    setTimeout(() => builds.close(), 20);
    await ended;
    await expect(fs.access(buildRecordsDir(root))).rejects.toThrow();
    await expect(build()).rejects.toThrow("the server is stopping");
  });

  it("compiles here where the thread does not start", async () => {
    const lines: string[] = [];
    const log = (line: string) => lines.push(line);
    const missing = () => path.join(shipped, "missing.mjs");
    expect(await outcome(index("here"), { thread: missing, log })).toBe("here");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("compiling on the server's own thread");
  });

  it("gets ready only for a workbench it has not built", async () => {
    const flag = path.join(shipped, "warmed");
    const file = path.join(shipped, "says.mjs");
    await fs.writeFile(
      file,
      `import fs from "node:fs";
fs.appendFileSync(${JSON.stringify(flag)}, "s");
await import("./${COMPILE_WORKER_FILE}");
`,
    );
    const started = () => fs.readFile(flag, "utf8").catch(() => "");
    const first = await bench(index("warm"), { thread: () => file });
    const it = [{ agentDir: first.root, id: "desk" }];
    await first.builds.warm(it);
    await vi.waitFor(async () => expect(await started()).toBe("s"), 30_000);
    // The build uses the one that is ready.
    await (await first.build()).commit();
    expect(await started()).toBe("s");
    first.builds.close();

    // Another server with the same code: what the first one built is there.
    const again = new WorkbenchBuilds(hostFor(first.root, { thread: () => file }));
    await again.warm(it);
    // One never opened, or not since an update, beside one that was is not waited for.
    const record = path.join(buildRecordsDir(first.root), "desk.json");
    const old = path.join(buildRecordsDir(first.root), "old.json");
    await fs.writeFile(old, JSON.stringify({ key: "", code: "older", pages: false, files: {} }));
    await fs.utimes(old, new Date(0), new Date(0));
    await again.warm([...it, ...["other", "old"].map((id) => ({ agentDir: first.root, id }))]);
    const none = new WorkbenchBuilds(hostFor(first.root, { thread: () => null }));
    await none.warm([{ agentDir: first.root, id: "other" }]);
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    expect(await started()).toBe("s");

    // Nor for one the app came with that nobody has opened yet; one from before the update counts.
    const { revision } = (await readFolderSource(first.dir, "desk"))!.folder;
    const packedDir = path.join(shipped, "workbench-builds");
    await fs.mkdir(packedDir);
    await fs.writeFile(path.join(packedDir, "one.json"), JSON.stringify({ revision }));
    const installed = new WorkbenchBuilds(
      hostFor(first.root, { thread: () => file, codeFile: path.join(shipped, "server.js") }),
    );
    await installed.warm([{ agentDir: first.root, id: "never", dir: first.dir }]);
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    expect(await started()).toBe("s");

    // What came with the app, though just taken, leaves the others' compiler to be readied.
    const came = path.join(buildRecordsDir(first.root), "came.json");
    const { code } = JSON.parse(await fs.readFile(record, "utf8")) as { code: string };
    await fs.writeFile(
      came,
      JSON.stringify({ key: "", code, packed: true, pages: false, files: {} }),
    );
    const packed = [{ agentDir: first.root, id: "came" }];
    await again.warm(packed);
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    expect(await started()).toBe("s");
    open.push(again);
    await again.warm([...packed, { agentDir: first.root, id: "old" }]);
    await vi.waitFor(async () => expect(await started()).toBe("ss"), 30_000);

    // Another server with the same compile thread: nothing to do. With another one: ready again.
    const codeFile = path.join(shipped, "server.js");
    await fs.writeFile(codeFile, "v2");
    const updated = (thread: string) => {
      const builds = new WorkbenchBuilds(hostFor(first.root, { thread: () => thread, codeFile }));
      open.push(builds);
      return builds.warm(it);
    };
    await updated(file);
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    expect(await started()).toBe("ss");
    const other = path.join(shipped, "says-too.mjs");
    await fs.writeFile(other, `${await fs.readFile(file, "utf8")}// v2\n`);
    await updated(other);
    await vi.waitFor(async () => expect(await started()).toBe("sss"), 30_000);
  });

  it.runIf(process.platform === "darwin")("takes a thread where no process starts", async () => {
    const file = path.join(shipped, "thread-only.mjs");
    await fs.writeFile(
      file,
      `import { parentPort } from "node:worker_threads";
if (parentPort === null) process.exit(1);
await import("./${COMPILE_WORKER_FILE}");
`,
    );
    const lines: string[] = [];
    const log = (line: string) => lines.push(line);
    expect(await outcome(index("thread"), { thread: () => file, apart: true, log })).toBe("thread");
    expect(lines).toEqual([]);
  });

  it.skipIf(process.platform === "win32")("ends with a server that is killed", async () => {
    const hangs = path.join(shipped, "hangs.mjs");
    await fs.writeFile(hangs, "for (;;);");
    const server = path.join(shipped, "server.mjs");
    await fs.writeFile(
      server,
      `import { spawn } from "node:child_process";
const child = spawn(process.execPath, [${JSON.stringify(worker())}, String(process.pid)], {
  stdio: ["ignore", "ignore", "ignore", "ipc"],
  serialization: "advanced",
});
child.once("message", () => {
  child.send({ data: { compiler: ${JSON.stringify(hangs)} } });
  child.send({ nodeTypes: null });
  setTimeout(() => console.log(child.pid), 500);
});
`,
    );
    const parent = spawn(process.execPath, [server], { stdio: ["ignore", "pipe", "inherit"] });
    const pid = Number(await new Promise((resolve) => parent.stdout.once("data", resolve)));
    const alive = () => {
      try {
        return process.kill(pid, 0);
      } catch {
        return false;
      }
    };
    expect(alive()).toBe(true);
    parent.kill("SIGKILL");
    try {
      await vi.waitFor(() => expect(alive()).toBe(false), 30_000);
    } finally {
      if (alive()) process.kill(pid, "SIGKILL");
    }
  });

  it("fails the load a dying thread was at, and starts another for the next", async () => {
    const file = path.join(shipped, "dies-once.mjs");
    const flag = path.join(shipped, "died");
    await fs.writeFile(
      file,
      `import fs from "node:fs";
import { parentPort } from "node:worker_threads";
if (fs.existsSync(${JSON.stringify(flag)})) await import("./${COMPILE_WORKER_FILE}");
else {
  parentPort.postMessage({ ready: true });
  parentPort.on("message", ({ id, job }) => {
    if (!job) return;
    parentPort.postMessage({ taken: id });
    fs.writeFileSync(${JSON.stringify(flag)}, "");
    setTimeout(() => process.exit(3), 50);
  });
}
`,
    );
    const { build } = await bench(index("again"), { thread: () => file });
    await expect(build()).rejects.toThrow("the compiler stopped before it was done");
    expect(((await (await build()).load()) as { said: string }).said).toBe("again");
  });
});

/** As a thread, and as the process the desktop app on macOS makes of it. */
const forms = process.platform === "darwin" ? [false, true] : [false];

describe.each(forms)("the compiler's jobs, as a process: %s", { timeout: 120_000 }, (apart) => {
  let dir = "";
  let threads: CompilerThread[] = [];

  /** Stands for the compiler: a job's name says what becomes of it, the answer who did it. */
  const FAKE = `import { appendFileSync } from "node:fs";
import { parentPort, threadId } from "node:worker_threads";
const answer = (m) => (parentPort ? parentPort.postMessage(m) : process.send(m));
appendFileSync(new URL("./starts", import.meta.url), "s");
const who = parentPort ? threadId : process.pid;
(parentPort ?? process).on("message", ({ id, job }) => {
  if (!job) return;
  answer({ taken: id });
  if (job.folder === "dies") return setTimeout(() => process.exit(3), 50);
  if (job.folder === "last") {
    answer({ id, output: { name: job.folder, threadId: who } });
    process.exit(4);
  }
  if (job.folder === "hangs") for (;;);
  answer({ id, output: { name: job.folder, threadId: who } });
});
answer({ ready: true });
`;

  beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "workbench-jobs-"));
    await fs.writeFile(path.join(dir, "fake.mjs"), FAKE);
  });
  afterEach(() => {
    for (const thread of threads) thread.close();
    threads = [];
  });
  afterAll(() => fs.rm(dir, { recursive: true, force: true }));

  function compiler(options: { idleMs?: number; limitMs?: number } = {}) {
    const data = () => ({ compiler: "", platform: {}, keys: [] }) as never;
    const thread = new CompilerThread(path.join(dir, "fake.mjs"), data, { ...options, apart });
    threads.push(thread);
    const order: string[] = [];
    const run = async (name: string) => {
      const job = { folder: name, web: { kind: "dir", dir } } as unknown as ThreadJob;
      try {
        const output = (await thread.run(job)) as unknown as { name: string; threadId: number };
        return output;
      } catch (err) {
        return (err as Error).message;
      } finally {
        order.push(name);
      }
    };
    return { run, order, thread };
  }

  it("loses only the job that kills it", async () => {
    const { run, order } = compiler();
    const [a, dies, b, c] = await Promise.all(["a", "dies", "b", "c"].map(run));
    expect(dies).toBe(
      "the compiler stopped before it was done: it ended with 3; reload to try again",
    );
    expect([a, b, c]).toMatchObject([{ name: "a" }, { name: "b" }, { name: "c" }]);
    expect(order).toEqual(["a", "dies", "b", "c"]);
  });

  it("asks no job to pay for the one before it", async () => {
    const { run, order } = compiler();
    const done = await Promise.all(["last", "b", "last", "c"].map(run));
    expect(done).toMatchObject([{ name: "last" }, { name: "b" }, { name: "last" }, { name: "c" }]);
    expect(order).toEqual(["last", "b", "last", "c"]);
  });

  it("tells of a thread that dies before it takes any", async () => {
    const file = path.join(dir, "short.mjs");
    await fs.writeFile(
      file,
      `import { parentPort } from "node:worker_threads";
const up = { ready: true };
if (parentPort) parentPort.postMessage(up);
else process.send(up);
(parentPort ?? process).on("message", ({ job }) => job && process.exit(5));
`,
    );
    const thread = new CompilerThread(file, () => ({}) as never, { apart });
    threads.push(thread);
    const job = { folder: "a", web: { kind: "dir", dir } } as unknown as ThreadJob;
    await expect(thread.run(job)).rejects.toThrow("the compiler stopped before it was done");
  });

  it("gives up only the job that never ends", async () => {
    const { run, order } = compiler({ limitMs: 15_000 });
    const [hangs, b, c] = await Promise.all(["hangs", "b", "c"].map(run));
    expect(hangs).toMatch(/^compiling took longer than .* and was stopped; reload to try again$/);
    expect([b, c]).toMatchObject([{ name: "b" }, { name: "c" }]);
    expect(order).toEqual(["hangs", "b", "c"]);
  });

  it("still gets the compiler ready after looking for hints", async () => {
    const file = path.join(dir, "orders.mjs");
    const seen = path.join(dir, "orders");
    await fs.writeFile(
      file,
      `import { appendFileSync } from "node:fs";
import { parentPort } from "node:worker_threads";
const answer = (message) => (parentPort ? parentPort.postMessage(message) : process.send(message));
answer({ ready: true });
(parentPort ?? process).on("message", (order) => {
  if ("nodeTypes" in order) appendFileSync(${JSON.stringify(seen)}, "ready ");
  if ("hints" in order) answer({ id: order.id, output: [] });
});
`,
    );
    const thread = new CompilerThread(file, () => ({}) as never, { apart });
    threads.push(thread);
    expect(await thread.hints({ pages: [], components: [] })).toEqual([]);
    thread.warm(null);
    await expect
      .poll(() => fs.readFile(seen, "utf8").catch(() => ""), { timeout: 30_000 })
      .toBe("ready ");
  });

  it("gives up looking for hints in words of its own", async () => {
    const file = path.join(dir, "silent.mjs");
    await fs.writeFile(
      file,
      `import { parentPort } from "node:worker_threads";
const up = { ready: true };
if (parentPort) parentPort.postMessage(up);
else process.send(up);
(parentPort ?? process).on("message", () => undefined);
`,
    );
    const thread = new CompilerThread(file, () => ({}) as never, { apart, limitMs: 3_000 });
    threads.push(thread);
    await expect(thread.hints({ pages: [], components: [] })).rejects.toThrow(
      "looking for them took longer than 3 seconds",
    );
  });

  it("is got ready ahead, and ends when nothing comes", async () => {
    const { run, thread } = compiler({ idleMs: 3_000 });
    const starts = () => fs.readFile(path.join(dir, "starts"), "utf8").catch(() => "");
    await fs.rm(path.join(dir, "starts"), { force: true });
    thread.warm(null);
    thread.warm(null);
    expect(await run("a")).toMatchObject({ name: "a" });
    expect(await starts()).toBe("s");
    await new Promise((resolve) => setTimeout(resolve, 5_000));
    expect(await run("b")).toMatchObject({ name: "b" });
    expect(await starts()).toBe("ss");
  });

  it("starts nothing without the data it is to be given", async () => {
    await fs.rm(path.join(dir, "starts"), { force: true });
    const data = () => {
      throw new Error("no compiler");
    };
    const thread = new CompilerThread(path.join(dir, "fake.mjs"), data, { apart });
    threads.push(thread);
    thread.warm(null);
    await expect(thread.run({ folder: "a" } as unknown as ThreadJob)).rejects.toThrow(
      "no compiler",
    );
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    await expect(fs.access(path.join(dir, "starts"))).rejects.toThrow();
  });

  it("ends after a while without work", async () => {
    const { run } = compiler({ idleMs: 300 });
    const [a, b] = await Promise.all(["a", "b"].map(run));
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    const c = await run("c");
    const id = (done: typeof a) => (done as { threadId: number }).threadId;
    expect(id(b)).toBe(id(a));
    expect(id(c)).not.toBe(id(a));
  });
});
