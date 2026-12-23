/**
 * The file tools under the sandbox (tools/fs-port.ts, tools/fs-worker.ts): a confined
 * Session's read_file, edit_file and write_file do their file-system work in a helper
 * process the Session's confiner wraps, so the backend that bounds its commands bounds
 * them too. The helper serves the port's primitives over JSON lines; the same tool code
 * runs against it and against this process.
 *
 * - The helper's port agrees with the in-process one, errors and their codes included.
 * - The Environment works through the helper when the confiner rewrites the helper's argv,
 *   and in-process when the confiner leaves it alone.
 * - One helper serves a Session: reused across calls, started over when the confiner's
 *   answer changes, killed by an abort and on dispose.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Environment } from "../src/environment/index.js";
import { SandboxedFsHost, fsWorkerArgv } from "../src/environment/tools/fs-worker.js";
import { describeFsError, errorCode, localFsPort } from "../src/environment/tools/fs-port.js";
import type { FsPort } from "../src/environment/tools/fs-port.js";
import { EDIT_FILE_NAME } from "../src/environment/tools/edit-file.js";
import { READ_FILE_NAME } from "../src/environment/tools/read-file.js";
import { WRITE_FILE_NAME } from "../src/environment/tools/write-file.js";
import { toolCall } from "@prismshadow/amsp/records";
import type { ConfinedSpawn, SpawnConfiner, ToolConfig } from "../src/interfaces/index.js";

let tmp: string;

beforeEach(async () => {
  tmp = await realpath(await mkdtemp(path.join(tmpdir(), "penguin-fs-helper-")));
});

afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

/** A confiner's answer that names the helper as it is, with a runner entry so it reads as confined. */
const marked = (): ConfinedSpawn => ({ argv: fsWorkerArgv(), env: { PENGUIN_TEST_HELPER: "1" } });

describe("the helper's port", () => {
  let host: SandboxedFsHost;
  let port: FsPort;
  beforeEach(() => {
    host = new SandboxedFsHost();
    port = host.portFor(marked());
  });
  afterEach(() => {
    host.dispose();
  });

  it("answers every primitive like the in-process port", async () => {
    const file = path.join(tmp, "a.txt");
    await writeFile(file, "alpha\nbeta\n", { mode: 0o640 });
    await mkdir(path.join(tmp, "sub"));
    await symlink(file, path.join(tmp, "link.txt"));
    for (const fs of [localFsPort, port]) {
      const st = await fs.stat(file);
      expect(st).toMatchObject({ isFile: true, isDirectory: false, size: 11 });
      // Permission bits are a POSIX fact; Windows answers a fixed 0o666.
      if (process.platform !== "win32") expect(st.mode & 0o777).toBe(0o640);
      expect((await fs.readFile(file)).toString()).toBe("alpha\nbeta\n");
      expect((await fs.readRange(file, 6, 100)).toString()).toBe("beta\n");
      expect((await fs.readRange(file, 100, 10)).length).toBe(0);
      expect(await fs.readdir(tmp)).toEqual(
        expect.arrayContaining([
          { name: "a.txt", isFile: true, isDirectory: false },
          { name: "sub", isFile: false, isDirectory: true },
        ]),
      );
      expect(await fs.realpath(path.join(tmp, "link.txt"))).toBe(file);
      expect(await fs.readlink(path.join(tmp, "link.txt"))).toBe(file);
    }
    await port.mkdir(path.join(tmp, "deep", "er"));
    expect((await localFsPort.stat(path.join(tmp, "deep", "er"))).isDirectory).toBe(true);
    // A write through the link lands on the file it names, with the mode asked for.
    await port.writeFileAtomic(path.join(tmp, "link.txt"), Buffer.from("gamma\n"), {
      mode: 0o600,
      followSymlinks: true,
    });
    expect(await readFile(file, "utf8")).toBe("gamma\n");
    if (process.platform !== "win32")
      expect((await localFsPort.stat(file)).mode & 0o777).toBe(0o600);
    expect(await readFile(path.join(tmp, "link.txt"), "utf8")).toBe("gamma\n");
  });

  it("writes over the version the other port saw, and leaves any other as it is", async () => {
    const file = path.join(tmp, "a.txt");
    // An edit that begins in this process can end in the helper.
    for (const [seeing, fs] of [
      [port, localFsPort],
      [localFsPort, port],
    ] as const) {
      await writeFile(file, "one\n");
      const seen = (await seeing.stat(file)).version;
      await fs.writeFileAtomic(file, Buffer.from("two\n"), { ifVersion: seen });
      expect(await readFile(file, "utf8")).toBe("two\n");
      // The same length as before: size alone cannot tell the versions apart.
      const late = fs.writeFileAtomic(file, Buffer.from("SIX\n"), { ifVersion: seen });
      await expect(late).rejects.toMatchObject({ code: "ECHANGED" });
      expect(await readFile(file, "utf8")).toBe("two\n");
      expect(await readdir(tmp)).toEqual(["a.txt"]);
    }
  });

  it("carries an error's code across, so the tools diagnose as they do in-process", async () => {
    for (const fs of [localFsPort, port]) {
      await expect(fs.stat(path.join(tmp, "missing"))).rejects.toMatchObject({ code: "ENOENT" });
      await expect(fs.readFile(tmp)).rejects.toMatchObject({ code: "EISDIR" });
      await expect(fs.readlink(path.join(tmp, "a.txt"))).rejects.toMatchObject({
        code: "ENOENT",
      });
    }
  });

  it("downloads through the helper, and refuses a body past the cap with ETOOBIG", async () => {
    const server = createServer((req, res) => {
      if (req.url === "/big") {
        res.writeHead(200, { "content-type": "image/png", "content-length": "99999999" });
        res.end();
        return;
      }
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
      res.end("hello");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      for (const fs of [localFsPort, port]) {
        const res = await fs.fetch(`${base}/ok`, { maxBytes: 1000 });
        expect(res).toMatchObject({
          ok: true,
          status: 200,
          contentType: "text/plain; charset=utf-8",
        });
        expect(res.bytes.toString()).toBe("hello");
        await expect(fs.fetch(`${base}/big`, { maxBytes: 1000 })).rejects.toMatchObject({
          code: "ETOOBIG",
          size: 99999999,
        });
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("names the sandbox when a refused effect comes back as a permission error", async () => {
    const err = Object.assign(new Error("EROFS: read-only file system"), { code: "EROFS" });
    expect(describeFsError(err, true)).toContain("refused by this session's sandbox");
    expect(describeFsError(err, false)).toBe("EROFS: read-only file system");
    expect(errorCode(err)).toBe("EROFS");
  });
});

describe("one helper per Session", () => {
  it("is reused across calls, started over when the confiner's answer changes, and stopped on dispose", async () => {
    const starts: ConfinedSpawn[] = [];
    const host = new SandboxedFsHost((confined) => {
      starts.push(confined);
      const [program, ...args] = confined.argv;
      return spawn(program!, args, {
        stdio: ["pipe", "pipe", "pipe"],
        env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", ...confined.env },
      });
    });
    try {
      const a = host.portFor(marked());
      await a.stat(tmp);
      await a.readdir(tmp);
      expect(starts).toHaveLength(1);
      expect(host.running).toBe(true);
      // The same answer again: the same helper. Another answer: a fresh one.
      await host.portFor(marked()).stat(tmp);
      expect(starts).toHaveLength(1);
      const b = host.portFor({ argv: fsWorkerArgv(), env: { PENGUIN_TEST_HELPER: "2" } });
      await b.stat(tmp);
      expect(starts).toHaveLength(2);
      expect(starts[1]!.env).toEqual({ PENGUIN_TEST_HELPER: "2" });
    } finally {
      host.dispose();
    }
    expect(host.running).toBe(false);
    await expect(host.portFor(marked()).stat(tmp)).rejects.toThrow(/disposed/);
  });

  it("an abort kills the helper mid-operation, and the next call starts a fresh one", async () => {
    // A download that never finishes: the helper is stuck inside it until the abort.
    const server = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "image/png" });
      res.write("partial");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    let started = 0;
    const host = new SandboxedFsHost((confined) => {
      started += 1;
      const [program, ...args] = confined.argv;
      return spawn(program!, args, { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env } });
    });
    try {
      const port = host.portFor(marked());
      const ac = new AbortController();
      const pending = port.fetch(`${base}/stall`, { maxBytes: 1000, signal: ac.signal });
      setTimeout(() => ac.abort(), 100);
      await expect(pending).rejects.toMatchObject({ name: "AbortError" });
      expect(host.running).toBe(false);
      expect((await port.stat(tmp)).isDirectory).toBe(true);
      expect(started).toBe(2);
    } finally {
      host.dispose();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("an abort leaves the work the helper does for other calls alone", async () => {
    // Two downloads at once: one is aborted, the other finishes afterwards.
    let finish: (() => void) | undefined;
    const server = createServer((req, res) => {
      res.writeHead(200, { "content-type": "image/png" });
      res.write("partial");
      if (req.url === "/kept") finish = () => res.end(" and the rest");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const host = new SandboxedFsHost();
    try {
      const port = host.portFor(marked());
      const stop = new AbortController();
      const kept = port.fetch(`${base}/kept`, { maxBytes: 1000 });
      const stopped = port.fetch(`${base}/stopped`, { maxBytes: 1000, signal: stop.signal });
      await expect.poll(() => finish).toBeDefined();
      stop.abort();
      await expect(stopped).rejects.toMatchObject({ name: "AbortError" });
      finish!();
      expect((await kept).bytes.toString()).toBe("partial and the rest");
    } finally {
      host.dispose();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it.skipIf(process.platform === "win32")(
    "a stopped write that the helper comes to only later leaves the file as it is",
    async () => {
      let helper!: ReturnType<typeof spawn>;
      const host = new SandboxedFsHost((confined) => {
        const [program, ...args] = confined.argv;
        helper = spawn(program!, args, { stdio: ["pipe", "pipe", "pipe"] });
        return helper;
      });
      try {
        const file = path.join(tmp, "f.txt");
        const port = host.portFor(marked());
        await port.stat(tmp);
        helper.kill("SIGSTOP");
        const stop = new AbortController();
        const write = host
          .portFor(marked(), stop.signal)
          .writeFileAtomic(file, Buffer.from("stopped"), {});
        const refused = expect(write).rejects.toThrow("aborted");
        stop.abort();
        await writeFile(file, "newer");
        helper.kill("SIGCONT");
        await refused;
        expect(await readFile(file, "utf8")).toBe("newer");
        expect(await readdir(tmp)).toEqual(["f.txt"]);
      } finally {
        host.dispose();
      }
    },
  );

  it.skipIf(process.platform === "win32")(
    "a stopped write the helper never answers for gives way to a new helper",
    async () => {
      const helpers: Array<ReturnType<typeof spawn>> = [];
      const host = new SandboxedFsHost((confined) => {
        const [program, ...args] = confined.argv;
        const helper = spawn(program!, args, { stdio: ["pipe", "pipe", "pipe"] });
        helpers.push(helper);
        return helper;
      });
      try {
        const file = path.join(tmp, "f.txt");
        await writeFile(file, "kept");
        const port = host.portFor(marked());
        await port.stat(tmp);
        helpers[0]!.kill("SIGSTOP");
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        const stop = new AbortController();
        const write = host
          .portFor(marked(), stop.signal)
          .writeFileAtomic(file, Buffer.from("stopped"), {});
        const refused = expect(write).rejects.toMatchObject({ name: "AbortError" });
        stop.abort();
        await vi.advanceTimersByTimeAsync(10_000);
        await refused;
        vi.useRealTimers();
        expect((await port.readFile(file)).toString()).toBe("kept");
        expect(helpers).toHaveLength(2);
      } finally {
        vi.useRealTimers();
        host.dispose();
      }
    },
  );

  it.skipIf(process.platform === "win32")(
    "a stopped read ends at once, and those the disk never answers give way to a new helper",
    async () => {
      const pipe = path.join(tmp, "pipe"); // Nobody writes to it: opening it never comes back
      execFileSync("mkfifo", [pipe]);
      await writeFile(path.join(tmp, "f.txt"), "read");
      const host = new SandboxedFsHost();
      try {
        const stop = new AbortController();
        const port = host.portFor(marked(), stop.signal);
        const stuck = Array.from({ length: 3 }, () => port.readFile(pipe));
        const refused = Promise.all(
          stuck.map((read) => expect(read).rejects.toMatchObject({ name: "AbortError" })),
        );
        await port.stat(tmp); // The helper has come to the reads before it
        stop.abort();
        await refused;
        const next = await host.portFor(marked()).readFile(path.join(tmp, "f.txt"));
        expect(next.toString()).toBe("read");
      } finally {
        host.dispose();
      }
    },
  );

  it.skipIf(process.platform === "win32")(
    "a helper whose disk does not answer ends with the harness all the same",
    async () => {
      const pipe = path.join(tmp, "pipe");
      execFileSync("mkfifo", [pipe]);
      let helper!: ReturnType<typeof spawn>;
      const host = new SandboxedFsHost(({ argv: [program, ...args] }) => {
        helper = spawn(program!, args, { stdio: ["pipe", "pipe", "pipe"] });
        return helper;
      });
      try {
        const port = host.portFor(marked());
        const stuck = port.readFile(pipe).catch(() => "gone");
        await port.stat(tmp); // The helper has come to the read before it
        helper.stdin!.end(); // What is left of a harness that was killed
        expect(await stuck).toBe("gone");
        expect(helper.exitCode ?? helper.signalCode).not.toBeNull();
      } finally {
        host.dispose();
      }
    },
  );

  it("a helper that may rest ends after a while without work, and starts again for the next", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const host = new SandboxedFsHost(undefined, 60_000);
    try {
      const port = host.portFor(marked());
      await port.stat(tmp);
      await vi.advanceTimersByTimeAsync(59_000);
      await port.stat(tmp);
      await vi.advanceTimersByTimeAsync(59_000);
      expect(host.running).toBe(true);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(host.running).toBe(false);
      expect((await port.stat(tmp)).isDirectory).toBe(true);
    } finally {
      vi.useRealTimers();
      host.dispose();
    }
  });

  it("a helper that cannot start fails the operation with the spawn error", async () => {
    const host = new SandboxedFsHost();
    try {
      const port = host.portFor({ argv: ["definitely-not-a-real-runner-xyz", "--", "x"] });
      await expect(port.stat(tmp)).rejects.toThrow(/sandbox: the file helper could not start/);
    } finally {
      host.dispose();
    }
  });
});

describe("the file tools through the helper", () => {
  const toolConfig = (): ToolConfig => ({
    customTools: [
      { name: WRITE_FILE_NAME, description: "t", permission: "rw" },
      { name: EDIT_FILE_NAME, description: "t", permission: "rw" },
      { name: READ_FILE_NAME, description: "t", permission: "r" },
    ],
    mcpServers: [],
  });
  /** A confiner that names the helper as it is, plus a runner entry — enough for the Environment to route through it. */
  const confining: SpawnConfiner = (argv) => ({
    argv: [...argv],
    env: { PENGUIN_TEST_HELPER: "1" },
  });

  async function execute(env: Environment, name: string, args: Record<string, unknown>) {
    const call = toolCall({ name, arguments: JSON.stringify(args), toolCallId: "t1" });
    let output = "";
    let status: string | undefined;
    for await (const msg of env.executeTool({ toolCall: call })) {
      const p = msg.payload as { type?: string; output?: string; status?: string };
      if (p.type === "tool_call_output") {
        output = p.output ?? "";
        status = p.status;
      }
    }
    return { output, status };
  }

  it("writes, edits and reads through the helper, with the same output as in-process", async () => {
    const seen: unknown[] = [];
    const env = new Environment({
      workspaceDir: tmp,
      toolConfig: toolConfig(),
      sessionScratchpadDir: path.join(tmp, "scratchpad", "s1"),
      confineSpawn: () => (argv, opts) => {
        seen.push(opts);
        return confining(argv, opts);
      },
    });
    try {
      await env.listTools();
      const file = path.join(tmp, "note.txt");
      const written = await execute(env, WRITE_FILE_NAME, {
        file_path: file,
        content: "one\ntwo\n",
      });
      expect(written.status).toBe("completed");
      expect(written.output).toContain("Created");
      expect(await readFile(file, "utf8")).toBe("one\ntwo\n");
      const edited = await execute(env, EDIT_FILE_NAME, {
        file_path: file,
        old_string: "two",
        new_string: "three",
      });
      expect(edited.status).toBe("completed");
      expect(edited.output).toContain("-two");
      expect(edited.output).toContain("+three");
      const read = await execute(env, READ_FILE_NAME, { file_path: "note.txt" });
      expect(read.output.split("\n")).toEqual(["     1\tone", "     2\tthree"]);
      // A missing path is diagnosed through the helper too, with the directory's entries.
      const missing = await execute(env, READ_FILE_NAME, { file_path: "nope.txt" });
      expect(missing.status).toBe("fatal");
      expect(missing.output).toContain("has no entry");
      expect(missing.output).toContain("note.txt");
      // The helper is confined with the Session's scope, like a command.
      expect(seen[0]).toEqual({
        cwd: tmp,
        workspaceDir: tmp,
        scratchpadDir: path.join(tmp, "scratchpad", "s1"),
      });
    } finally {
      env.dispose();
    }
  });

  it("reads an image through the helper", async () => {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
      "base64",
    );
    await writeFile(path.join(tmp, "dot.png"), png);
    const env = new Environment({
      workspaceDir: tmp,
      toolConfig: toolConfig(),
      confineSpawn: () => confining,
    });
    try {
      await env.listTools();
      const call = toolCall({
        name: READ_FILE_NAME,
        arguments: JSON.stringify({ file_path: "dot.png" }),
        toolCallId: "t2",
      });
      let images: string[] | undefined;
      for await (const msg of env.executeTool({ toolCall: call })) {
        const p = msg.payload as { type?: string; images?: string[] };
        if (p.type === "tool_call_output") images = p.images;
      }
      expect(images).toEqual([`data:image/png;base64,${png.toString("base64")}`]);
    } finally {
      env.dispose();
    }
  });

  it("reports a refused write as the sandbox's doing", async () => {
    if (process.platform === "win32" || process.getuid?.() === 0) return;
    const locked = path.join(tmp, "locked");
    await mkdir(locked);
    await writeFile(path.join(locked, "f.txt"), "x");
    await chmod(locked, 0o555);
    const env = new Environment({
      workspaceDir: tmp,
      toolConfig: toolConfig(),
      confineSpawn: () => confining,
    });
    try {
      await env.listTools();
      const written = await execute(env, WRITE_FILE_NAME, {
        file_path: path.join(locked, "f.txt"),
        content: "y",
      });
      expect(written.status).toBe("fatal");
      expect(written.output).toContain("refused by this session's sandbox");
    } finally {
      env.dispose();
      await chmod(locked, 0o755);
    }
  });

  it("works in this process when the confiner leaves the helper's argv alone", async () => {
    let asked = 0;
    const env = new Environment({
      workspaceDir: tmp,
      toolConfig: toolConfig(),
      confineSpawn: () => (argv) => {
        asked += 1;
        return { argv };
      },
    });
    try {
      await env.listTools();
      const file = path.join(tmp, "plain.txt");
      const written = await execute(env, WRITE_FILE_NAME, { file_path: file, content: "z" });
      expect(written.status).toBe("completed");
      expect(await readFile(file, "utf8")).toBe("z");
      expect(asked).toBe(1);
    } finally {
      env.dispose();
    }
  });
});

describe("WSL UNC paths through the helper", () => {
  const linuxWorkerWrapper = `
const root = process.argv[1];
const workerSource = process.argv[2];
Object.defineProperty(process, "platform", { value: "linux" });
const fsp = require("node:fs/promises");
const nodePath = require("node:path");
const Module = require("node:module");
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "node:path" || request === "path") return nodePath.posix;
  return origLoad.apply(this, arguments);
};
const map = (p) => {
  if (process.platform === "win32") return p;
  if (p === "/home/ws" || p.startsWith("/home/ws/")) {
    const rel = p.slice("/home/ws".length).replace(/^\\/+/, "");
    return rel ? nodePath.join(root, ...rel.split("/")) : root;
  }
  if (p === "/mnt/c/ws" || p.startsWith("/mnt/c/ws/")) {
    const rel = p.slice("/mnt/c/ws".length).replace(/^\\/+/, "");
    return rel ? nodePath.join(root, ...rel.split("/")) : root;
  }
  if (p === "/") return root;
  throw Object.assign(new Error("ENOENT: no such file or directory, open '" + p + "'"), { code: "ENOENT" });
};
const orig = {
  stat: fsp.stat.bind(fsp),
  lstat: fsp.lstat.bind(fsp),
  readFile: fsp.readFile.bind(fsp),
  open: fsp.open.bind(fsp),
  readdir: fsp.readdir.bind(fsp),
  realpath: fsp.realpath.bind(fsp),
  readlink: fsp.readlink.bind(fsp),
  mkdir: fsp.mkdir.bind(fsp),
  writeFile: fsp.writeFile.bind(fsp),
  rename: fsp.rename.bind(fsp),
  rm: fsp.rm.bind(fsp),
};
fsp.stat = (p) => orig.stat(map(p));
fsp.lstat = (p) => orig.lstat(map(p));
fsp.readFile = (p, ...rest) => orig.readFile(map(p), ...rest);
fsp.open = (p, ...rest) => orig.open(map(p), ...rest);
fsp.readdir = (p, ...rest) => orig.readdir(map(p), ...rest);
fsp.mkdir = (p, ...rest) => orig.mkdir(map(p), ...rest);
fsp.writeFile = (p, ...rest) => orig.writeFile(map(p), ...rest);
fsp.rename = (a, b) => orig.rename(map(a), map(b));
fsp.rm = (p, ...rest) => orig.rm(map(p), ...rest);
fsp.realpath = async (p) => {
  if (p === "/home/ws/link.txt") return "/home/ws/note.txt";
  if (p === "/home/ws/root-link") return "/";
  if (p === "/mnt/c/ws/link.txt") return "/mnt/c/ws/sub/note.txt";
  map(p);
  return p;
};
fsp.readlink = async (p) => {
  if (p === "/home/ws/link.txt") return "/home/ws/note.txt";
  if (p === "/home/ws/rel-link.txt" || p === "/mnt/c/ws/rel-link.txt") return "note.txt";
  if (p === "C:\\\\ws\\\\posix-link.txt") return "/mnt/c/ws/note.txt";
  throw Object.assign(new Error("EINVAL: invalid argument, readlink '" + p + "'"), { code: "EINVAL" });
};
new Function(workerSource)();
`;

  function linuxHost(
    wslDistroName?: string,
    platform: NodeJS.Platform = "linux",
  ): { host: SandboxedFsHost; port: FsPort } {
    const [, , source] = fsWorkerArgv();
    const host = new SandboxedFsHost();
    const env: Record<string, string> = {};
    if (wslDistroName !== undefined) env.WSL_DISTRO_NAME = wslDistroName;
    else env.WSL_DISTRO_NAME = "";
    const script = linuxWorkerWrapper.replace('"linux"', JSON.stringify(platform));
    const port = host.portFor({
      argv: [process.execPath, "-e", script, tmp, source!],
      env,
    });
    return { host, port };
  }

  it("maps wsl.localhost, wsl$, and extended UNC paths for the active distro and restores host spelling", async () => {
    const { host, port } = linuxHost("Ubuntu");
    try {
      await port.mkdir("\\\\wsl.localhost\\Ubuntu\\home\\ws\\sub");
      await port.writeFileAtomic(
        "\\\\wsl.localhost\\Ubuntu\\home\\ws\\sub\\note.txt",
        Buffer.from("hello wsl\n"),
        {},
      );
      expect(await readFile(path.join(tmp, "sub", "note.txt"), "utf8")).toBe("hello wsl\n");
      expect((await port.readFile("\\\\wsl$\\ubuntu\\home\\ws\\sub\\note.txt")).toString()).toBe(
        "hello wsl\n",
      );
      expect(
        (
          await port.readRange("\\\\?\\UNC\\wsl.localhost\\Ubuntu\\home\\ws\\sub\\note.txt", 6, 3)
        ).toString(),
      ).toBe("wsl");
      expect((await port.stat("\\\\wsl.localhost\\Ubuntu")).isDirectory).toBe(true);
      expect(await port.readdir("\\\\wsl.localhost\\Ubuntu\\home\\ws\\sub")).toEqual([
        { name: "note.txt", isFile: true, isDirectory: false },
      ]);
      expect(await port.realpath("\\\\wsl.localhost\\Ubuntu\\home\\ws\\link.txt")).toBe(
        "\\\\wsl.localhost\\Ubuntu\\home\\ws\\note.txt",
      );
      expect(await port.readlink("//wsl$/Ubuntu/home/ws/link.txt")).toBe(
        "\\\\wsl$\\Ubuntu\\home\\ws\\note.txt",
      );
      expect(await port.realpath("\\\\wsl.localhost\\Ubuntu\\home\\ws\\root-link")).toBe(
        "\\\\wsl.localhost\\Ubuntu\\",
      );
      expect(await port.readlink("\\\\wsl.localhost\\Ubuntu\\home\\ws\\rel-link.txt")).toBe(
        "note.txt",
      );
      expect((await port.readFile("C:\\ws\\sub\\note.txt")).toString()).toBe("hello wsl\n");
      expect(await port.realpath("C:\\ws\\link.txt")).toBe("C:\\ws\\sub\\note.txt");
      expect(await port.readlink("C:\\ws\\rel-link.txt")).toBe("note.txt");
    } finally {
      host.dispose();
    }

    const win = linuxHost("Ubuntu", "win32");
    try {
      expect(await win.port.readlink("C:\\ws\\posix-link.txt")).toBe("/mnt/c/ws/note.txt");
    } finally {
      win.host.dispose();
    }
  });

  it("does not map UNC paths from another distro or when WSL_DISTRO_NAME is unset", async () => {
    const mismatched = linuxHost("Ubuntu");
    try {
      await expect(
        mismatched.port.stat("\\\\wsl.localhost\\Debian\\home\\ws"),
      ).rejects.toMatchObject({ code: "ENOENT" });
    } finally {
      mismatched.host.dispose();
    }

    const unset = linuxHost();
    try {
      await expect(unset.port.stat("\\\\wsl.localhost\\Ubuntu\\home\\ws")).rejects.toMatchObject({
        code: "ENOENT",
      });
    } finally {
      unset.host.dispose();
    }
  });
});
