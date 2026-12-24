/**
 * Compiling on a thread of its own (src/compiler-thread.ts), with the file the server ships.
 *
 * - Given a Workbench, when it is compiled on the thread, then it gives what compiling here gives,
 *   and a Workbench with mistakes is refused in the same words.
 * - Given a compile, then the thread that asked goes on with its other work meanwhile.
 * - Given a server that stops during a compile, then the compile ends at once and keeps nothing.
 * - Given no thread file, or one that does not start, then it is compiled here, and the log says so.
 * - Given a thread that dies at work, then that load fails, and the next one gets a new thread.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { buildWorkbenchCompiler } from "../../../scripts/workbench-compiler.mjs";
import { buildRecordsDir, WorkbenchBuilds, type BuildsHost } from "../src/builds.js";
import { COMPILE_WORKER_FILE } from "../src/compiler-thread.js";
import { readFolderSource } from "../src/store.js";
import { agentWith, hostFor, index } from "./builds-fixture.js";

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
    const build = () => builds.build(at.root, read.folder, read.source, [], true);
    return { ...at, builds, build };
  }
  const outcome = async (source: string, over: Partial<BuildsHost>) => {
    const { build } = await bench(source, over);
    return build().then(
      async (made) => ((await made.load()) as { said: string }).said,
      (err: Error) => err.message,
    );
  };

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

  it("leaves the thread that asked to its other work", async () => {
    const { build } = await bench(index("busy"), { thread: worker });
    let turns = 0;
    const other = setInterval(() => turns++, 1);
    const before = performance.eventLoopUtilization();
    await build();
    const { active, idle } = performance.eventLoopUtilization(before);
    clearInterval(other);
    expect(turns).toBeGreaterThan(5);
    expect(idle).toBeGreaterThan(active);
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
  parentPort.on("message", () => { fs.writeFileSync(${JSON.stringify(flag)}, ""); process.exit(3); });
}
`,
    );
    const { build } = await bench(index("again"), { thread: () => file });
    await expect(build()).rejects.toThrow("the compiler stopped before it was done");
    expect(((await (await build()).load()) as { said: string }).said).toBe("again");
  });
});
