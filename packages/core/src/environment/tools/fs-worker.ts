/**
 * The file and inspection tools' sandboxed helper: a Node process the Session's sandbox confines
 * exactly as it confines a command, serving the {@link FsPort} primitives and bounded workspace
 * inspection ops (`listFiles`, `searchFiles`) over one JSON line per request on stdin and one per
 * answer on stdout (binary as base64). Every file-system effect of `read_file`, `list_files`,
 * `search_files`, `edit_file`, and `write_file` happens inside it when a Session is confined, so
 * the backend that bounds the Session's commands bounds its workspace tools too.
 *
 * Only a tiny bootstrapper travels on `-e` (well under Windows `CreateProcessW`'s 32,767-unit
 * command-line ceiling even when a Windows sandbox launcher base64-wraps the full job spec and
 * mask list); the deflate-packed worker runtime arrives on the first line of `stdin` using only
 * builtin Node modules, followed by JSON-line RPC requests. One helper serves a Session:
 * `listFiles` and `searchFiles` cancel per-call via `{ op: "__cancel" }` without killing
 * concurrent operations on the shared helper, while a stalled `fetch` abort still kills and
 * restarts the helper.
 */
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import readline from "node:readline";
import { deflateRawSync } from "node:zlib";
import type { ConfinedSpawn } from "../../interfaces/index.js";
import type { FsDirent, FsFetchResult, FsStat, ToolFs } from "./fs-port.js";
import { createGlobKit } from "./glob.js";
import { createGitignoreKit } from "./gitignore.js";
import {
  createInspectionOps,
  type ListFilesRequest,
  type ListFilesResponse,
  type SearchFilesRequest,
  type SearchFilesResponse,
} from "./inspection-ops.js";
import { createRegexKit } from "./safe-regex.js";
import { createSecretStoreKit } from "./secret-store.js";

function buildPackedWorkerRuntime(): string {
  const source = [
    "(function() {",
    "  const __name = (fn) => fn;",
    '  const { constants: fsConstants } = require("node:fs");',
    '  const fs = require("node:fs/promises");',
    '  const path = require("node:path");',
    '  const vm = require("node:vm");',
    '  const linux = process.platform !== "win32";',
    "  const DRIVE = /^([A-Za-z]):(?:[\\\\/](.*))?$/;",
    "  const WSL_UNC = /^[\\\\/]{2}(?:\\?[\\\\/]UNC[\\\\/])?(wsl\\.localhost|wsl\\$)[\\\\/]([^\\\\/]+)(?:[\\\\/](.*))?$/i;",
    "  const wslDistro = (process.env.WSL_DISTRO_NAME || '').toLowerCase();",
    "  function toLocal(p) {",
    "    if (!linux) return p;",
    "    const m = DRIVE.exec(p);",
    "    if (m) {",
    "      const rest = (m[2] || '').split(/[\\\\/]+/).filter(Boolean);",
    '      return ["/mnt/" + m[1].toLowerCase()].concat(rest).join("/");',
    "    }",
    "    const u = WSL_UNC.exec(p);",
    "    if (u) {",
    "      if (!wslDistro || u[2].toLowerCase() !== wslDistro) {",
    "        throw Object.assign(new Error('WSL UNC path \"' + p + '\" cannot be mapped inside this worker namespace'), { code: 'EACCES' });",
    "      }",
    "      const rest = (u[3] || '').split(/[\\\\/]+/).filter(Boolean);",
    '      return "/" + rest.join("/");',
    "    }",
    "    return p;",
    "  }",
    "  function fromLocal(p, like) {",
    "    if (!linux) return p;",
    "    if (DRIVE.test(like)) {",
    "      const m = /^\\/mnt\\/([a-z])(?:\\/(.*))?$/.exec(p);",
    "      if (!m) return p;",
    '      return m[1].toUpperCase() + ":\\\\" + (m[2] || "").split("/").join("\\\\");',
    "    }",
    "    const u = WSL_UNC.exec(like);",
    "    if (u && p.startsWith('/')) {",
    "      const tail = p.slice(1).split('/').filter(Boolean).join('\\\\');",
    "      const prefix = '\\\\\\\\' + u[1] + '\\\\' + u[2];",
    "      return tail ? prefix + '\\\\' + tail : prefix;",
    "    }",
    "    return p;",
    "  }",
    `  const globKit = (${createGlobKit.toString()})();`,
    `  const gitignoreKit = (${createGitignoreKit.toString()})(globKit);`,
    `  const regexKit = (${createRegexKit.toString()})(vm);`,
    `  const secretStoreKit = (${createSecretStoreKit.toString()})(path);`,
    `  const inspectionOps = (${createInspectionOps.toString()})({`,
    "    fs,",
    "    fsConstants,",
    "    path,",
    "    processPlatform: process.platform,",
    "    toLocal,",
    "    fromLocal,",
    "    globKit,",
    "    gitignoreKit,",
    "    regexKit,",
    "    secretStoreKit,",
    "  });",
    String.raw`
  async function writeAtomic(target, content, mode, followSymlinks) {
    let dest = target;
    if (followSymlinks) {
      for (let hop = 0; hop < 40; hop += 1) {
        let link;
        try {
          link = await fs.readlink(dest);
        } catch {
          break;
        }
        dest = path.resolve(path.dirname(dest), link);
      }
    }
    const tmp = path.join(
      path.dirname(dest),
      "." + path.basename(dest) + ".tmp-" + process.pid + "-" + Math.random().toString(36).slice(2, 8),
    );
    try {
      await fs.writeFile(tmp, content, mode === undefined ? { flush: true } : { mode, flush: true });
      if (mode !== undefined) await fs.chmod(tmp, mode);
      await fs.rename(tmp, dest);
    } catch (err) {
      await fs.rm(tmp, { force: true }).catch(() => undefined);
      throw err;
    }
  }
  const SAFE_READ_FLAGS =
    process.platform === "win32"
      ? "r"
      : fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW || 0) | (fsConstants.O_NONBLOCK || 0);
  const secretFsAdapter = { realpath: (t) => fs.realpath(t), readlink: (t) => fs.readlink(t) };
  async function openVerifiedWorkerRead(localTarget) {
    const preSecret = await secretStoreKit.secretStoreHit(secretFsAdapter, localTarget);
    if (preSecret !== null) {
      throw Object.assign(new Error("Refusing to read " + preSecret + ": secret store"), { code: "EACCES", secretName: preSecret });
    }
    const real = await fs.realpath(localTarget);
    const realSecret = await secretStoreKit.secretStoreHit(secretFsAdapter, real);
    if (realSecret !== null) {
      throw Object.assign(new Error("Refusing to read " + realSecret + ": secret store"), { code: "EACCES", secretName: realSecret });
    }
    const preStat = await fs.lstat(real, { bigint: true });
    if (preStat.isDirectory()) {
      throw Object.assign(new Error("EISDIR: illegal operation on a directory, read"), { code: "EISDIR" });
    }
    const fh = await fs.open(real, SAFE_READ_FLAGS);
    try {
      const openedStat = await fh.stat({ bigint: true });
      if (openedStat.isDirectory()) {
        throw Object.assign(new Error("EISDIR: illegal operation on a directory, read"), { code: "EISDIR" });
      }
      if (preStat.ino !== 0n && (openedStat.dev !== preStat.dev || openedStat.ino !== preStat.ino)) {
        throw Object.assign(new Error("target changed concurrently while opening"), { code: "EAGAIN" });
      }
      const postReal = await fs.realpath(real);
      const postSecret = await secretStoreKit.secretStoreHit(secretFsAdapter, postReal);
      if (postSecret !== null) {
        throw Object.assign(new Error("Refusing to read " + postSecret + ": secret store"), { code: "EACCES", secretName: postSecret });
      }
      const postStat = await fs.lstat(postReal, { bigint: true });
      if (postReal !== real || (postStat.ino !== 0n && (postStat.dev !== openedStat.dev || postStat.ino !== openedStat.ino))) {
        throw Object.assign(new Error("target changed concurrently while opening"), { code: "EAGAIN" });
      }
      if (process.platform === "linux") {
        try {
          const procReal = await fs.realpath("/proc/self/fd/" + fh.fd);
          const procSecret = await secretStoreKit.secretStoreHit(secretFsAdapter, procReal);
          if (procSecret !== null) {
            throw Object.assign(new Error("Refusing to read " + procSecret + ": secret store"), { code: "EACCES", secretName: procSecret });
          }
        } catch (err) {
          if (err && err.secretName) throw err;
        }
      }
      return fh;
    } catch (err) {
      await fh.close().catch(() => undefined);
      throw err;
    }
  }
  const controllers = new Map();
  const ops = {
    async stat({ p }) {
      const s = await fs.stat(toLocal(p));
      return { isFile: s.isFile(), isDirectory: s.isDirectory(), size: s.size, mode: s.mode };
    },
    async readFile({ p }) {
      const fh = await openVerifiedWorkerRead(toLocal(p));
      try {
        return (await fh.readFile()).toString("base64");
      } finally {
        await fh.close();
      }
    },
    async readRange({ p, position, length }) {
      const fh = await openVerifiedWorkerRead(toLocal(p));
      try {
        const buf = Buffer.alloc(length);
        const { bytesRead } = await fh.read(buf, 0, length, position);
        return buf.subarray(0, bytesRead).toString("base64");
      } finally {
        await fh.close();
      }
    },
    async readdir({ p, maxEntries }) {
      const target = await fs.realpath(toLocal(p));
      let dirFh = null;
      try {
        let openPath = target;
        if (process.platform === "linux") {
          dirFh = await fs.open(
            target,
            fsConstants.O_RDONLY |
              (fsConstants.O_DIRECTORY || 0) |
              (fsConstants.O_NOFOLLOW || 0) |
              (fsConstants.O_NONBLOCK || 0),
          );
          const fdPath = "/proc/self/fd/" + dirFh.fd;
          try {
            await fs.realpath(fdPath);
            openPath = fdPath;
          } catch {
            openPath = target;
          }
        }
        if (typeof maxEntries === "number") {
          const out = [];
          const dir = await fs.opendir(openPath);
          for await (const e of dir) {
            const item = { name: e.name, isFile: e.isFile(), isDirectory: e.isDirectory() };
            if (e.isSymbolicLink()) item.isSymbolicLink = true;
            out.push(item);
            if (out.length >= maxEntries) break;
          }
          return out;
        }
        const entries = await fs.readdir(openPath, { withFileTypes: true });
        return entries.map((e) => {
          const item = { name: e.name, isFile: e.isFile(), isDirectory: e.isDirectory() };
          if (e.isSymbolicLink()) item.isSymbolicLink = true;
          return item;
        });
      } finally {
        if (dirFh !== null) await dirFh.close().catch(() => undefined);
      }
    },
    async realpath({ p }) {
      return fromLocal(await fs.realpath(toLocal(p)), p);
    },
    async readlink({ p }) {
      return fromLocal(await fs.readlink(toLocal(p)), p);
    },
    async mkdir({ p }) {
      await fs.mkdir(toLocal(p), { recursive: true });
    },
    async writeFileAtomic({ p, content, mode, followSymlinks }) {
      await writeAtomic(toLocal(p), Buffer.from(content, "base64"), mode, followSymlinks === true);
    },
    async fetch({ url, maxBytes }, signal) {
      const res = await fetch(url, signal ? { signal } : {});
      const declared = Number(res.headers.get("content-length") || "");
      if (Number.isFinite(declared) && declared > maxBytes) {
        throw Object.assign(new Error("response body of " + declared + " bytes exceeds the limit"), { code: "ETOOBIG", size: declared });
      }
      const bytes = Buffer.from(await res.arrayBuffer());
      if (bytes.length > maxBytes) {
        throw Object.assign(new Error("response body of " + bytes.length + " bytes exceeds the limit"), { code: "ETOOBIG", size: bytes.length });
      }
      return { ok: res.ok, status: res.status, contentType: res.headers.get("content-type"), bytes: bytes.toString("base64") };
    },
    async listFiles(req, signal) {
      return inspectionOps.listFiles(req, signal);
    },
    async searchFiles(req, signal) {
      return inspectionOps.searchFiles(req, signal);
    },
  };
  const out = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");
  return function onLine(line) {
    let req;
    try {
      req = JSON.parse(line);
    } catch {
      return;
    }
    if (req.op === "__cancel") {
      const target = controllers.get(req.targetId);
      if (target) target.abort();
      return;
    }
    const op = ops[req.op];
    if (!op) {
      out({ id: req.id, ok: false, error: { code: "ENOSYS", message: "unknown op " + req.op } });
      return;
    }
    const ac = new AbortController();
    controllers.set(req.id, ac);
    op(req.args || {}, ac.signal).then(
      (result) => {
        controllers.delete(req.id);
        out({ id: req.id, ok: true, result: result === undefined ? null : result });
      },
      (err) => {
        controllers.delete(req.id);
        out({ id: req.id, ok: false, error: { code: err && err.code, message: err && err.message ? err.message : String(err), size: err && err.size, secretName: err && err.secretName } });
      },
    );
  };
})()`,
  ].join("\n");
  return deflateRawSync(Buffer.from(source, "utf8")).toString("base64");
}

const PACKED_WORKER_RUNTIME = buildPackedWorkerRuntime();

/**
 * Minimal CommonJS bootstrapper passed via `node -e` (< 300 characters so Windows `CreateProcessW`
 * never hits its 32,767-unit ceiling even when a sandbox launcher base64-encodes the job spec).
 * The first stdin line carries `PACKED_WORKER_RUNTIME`; all subsequent lines are JSONL requests.
 */
export const FS_WORKER_SOURCE =
  'const rl=require("node:readline").createInterface({input:process.stdin,terminal:false});' +
  "let h=null;" +
  'rl.on("line",(l)=>{if(!h){h=require("node:vm").runInThisContext(require("node:zlib").inflateRawSync(Buffer.from(l,"base64")).toString("utf8"));return;}h(l);});' +
  'process.stdin.on("end",()=>process.exit(0));';

/** The argv the helper is spawned as, before the confiner rewrites it. */
export function fsWorkerArgv(): string[] {
  return [process.execPath, "-e", FS_WORKER_SOURCE];
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
}

/** One running helper: the confiner's answer it was started from, its process and the requests in flight. */
interface Worker {
  key: string;
  child: ChildProcess;
  pending: Map<number, Pending>;
  cancelledIds: Map<number, ReturnType<typeof setTimeout>>;
  exited: boolean;
}

interface RequestOptions {
  signal?: AbortSignal;
  /**
   * When `true` (`listFiles`, `searchFiles`), aborting `signal` sends `{ op: "__cancel" }` to
   * cancel only that request in-place, leaving unrelated concurrent operations on the shared
   * helper alive. When `false` (`fetch`), aborting kills the helper outright.
   */
  cooperativeCancel?: boolean;
}

/**
 * The Session's helper, started on demand and kept until `dispose`. `portFor` answers a
 * port over the helper the confiner's answer describes, starting one when none runs or the
 * running one was started from a different answer.
 */
export class SandboxedFsHost {
  private worker: Worker | null = null;
  private nextId = 1;
  private disposed = false;

  constructor(private readonly spawnWorker: (spawn: ConfinedSpawn) => ChildProcess = start) {}

  /** A port over a helper started from `confined` (the confiner's answer for the helper argv). */
  portFor(confined: ConfinedSpawn): ToolFs {
    const key = JSON.stringify([confined.argv, confined.env ?? null]);
    const request = (
      op: string,
      args: Record<string, unknown>,
      opts?: RequestOptions,
    ): Promise<unknown> => this.request(key, confined, op, args, opts);
    const buffer = async (op: string, args: Record<string, unknown>): Promise<Buffer> =>
      Buffer.from((await request(op, args)) as string, "base64");
    return {
      sandboxed: true,
      stat: (p) => request("stat", { p }) as Promise<FsStat>,
      readFile: (p) => buffer("readFile", { p }),
      readRange: (p, position, length) => buffer("readRange", { p, position, length }),
      readdir: (p, maxEntries) =>
        request("readdir", maxEntries !== undefined ? { p, maxEntries } : { p }) as Promise<
          FsDirent[]
        >,
      realpath: (p) => request("realpath", { p }) as Promise<string>,
      readlink: (p) => request("readlink", { p }) as Promise<string>,
      mkdir: async (p) => {
        await request("mkdir", { p });
      },
      writeFileAtomic: async (p, content, opts) => {
        await request("writeFileAtomic", {
          p,
          content: content.toString("base64"),
          ...(opts.mode !== undefined ? { mode: opts.mode } : {}),
          ...(opts.followSymlinks !== undefined ? { followSymlinks: opts.followSymlinks } : {}),
        });
      },
      fetch: async (url, opts) => {
        const answer = (await request(
          "fetch",
          { url, maxBytes: opts.maxBytes },
          opts.signal ? { signal: opts.signal } : undefined,
        )) as {
          ok: boolean;
          status: number;
          contentType: string | null;
          bytes: string;
        };
        return { ...answer, bytes: Buffer.from(answer.bytes, "base64") } satisfies FsFetchResult;
      },
      listFiles: (req: ListFilesRequest, signal?: AbortSignal) =>
        request(
          "listFiles",
          req as unknown as Record<string, unknown>,
          signal ? { signal, cooperativeCancel: true } : { cooperativeCancel: true },
        ) as Promise<ListFilesResponse>,
      searchFiles: (req: SearchFilesRequest, signal?: AbortSignal) =>
        request(
          "searchFiles",
          req as unknown as Record<string, unknown>,
          signal ? { signal, cooperativeCancel: true } : { cooperativeCancel: true },
        ) as Promise<SearchFilesResponse>,
    };
  }

  /** Whether a helper is running right now (for tests and diagnostics). */
  get running(): boolean {
    return this.worker !== null && !this.worker.exited;
  }

  /** Stops the helper; the next port request starts a fresh one. */
  dispose(): void {
    this.disposed = true;
    this.stop(new Error("the file helper was disposed"));
  }

  private request(
    key: string,
    confined: ConfinedSpawn,
    op: string,
    args: Record<string, unknown>,
    opts?: RequestOptions,
  ): Promise<unknown> {
    const signal = opts?.signal;
    if (this.disposed) return Promise.reject(new Error("the file helper was disposed"));
    if (signal?.aborted) return Promise.reject(abortError());
    const worker = this.ensure(key, confined);
    const id = this.nextId++;
    return new Promise<unknown>((resolve, reject) => {
      const onAbort = (): void => {
        if (opts?.cooperativeCancel) {
          const pending = worker.pending.get(id);
          if (pending) {
            worker.pending.delete(id);
            if (!worker.exited) {
              worker.child.stdin?.write(`${JSON.stringify({ op: "__cancel", targetId: id })}\n`);
              // If the helper thread is wedged inside a kernel/FUSE syscall and never answers,
              // reap it once no unrelated request is still in flight on the shared helper.
              const grace = setTimeout(() => {
                worker.cancelledIds.delete(id);
                if (!worker.exited && worker.pending.size === 0 && this.worker === worker) {
                  this.stop(abortError());
                }
              }, 500);
              grace.unref?.();
              worker.cancelledIds.set(id, grace);
            }
            pending.reject(abortError());
          }
          return;
        }
        // The sandbox may be stalling the operation; the helper goes with the call.
        this.stop(abortError());
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      worker.pending.set(id, {
        resolve: (value) => {
          signal?.removeEventListener("abort", onAbort);
          resolve(value);
        },
        reject: (err) => {
          signal?.removeEventListener("abort", onAbort);
          reject(err);
        },
      });
      worker.child.stdin!.write(`${JSON.stringify({ id, op, args })}\n`, (err) => {
        if (err) this.settle(worker, id, { ok: false, error: { message: err.message } });
      });
    });
  }

  /** The running helper for `key`, or a fresh one — the previous one, started from another answer or exited, is stopped. */
  private ensure(key: string, confined: ConfinedSpawn): Worker {
    if (this.worker !== null && (this.worker.key !== key || this.worker.exited)) {
      this.stop(new Error("the file helper was restarted"));
    }
    if (this.worker !== null) return this.worker;
    const child = this.spawnWorker(confined);
    const worker: Worker = {
      key,
      child,
      pending: new Map(),
      cancelledIds: new Map(),
      exited: false,
    };
    let stderr = "";
    child.stderr?.setEncoding("utf8").on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-2048);
    });
    readline.createInterface({ input: child.stdout!, terminal: false }).on("line", (line) => {
      let msg: { id?: number; ok?: boolean; result?: unknown; error?: WireError };
      try {
        msg = JSON.parse(line) as typeof msg;
      } catch {
        return;
      }
      if (typeof msg.id === "number") this.settle(worker, msg.id, msg);
    });
    const onGone = (reason: string): void => {
      if (worker.exited) return;
      worker.exited = true;
      for (const timer of worker.cancelledIds.values()) clearTimeout(timer);
      worker.cancelledIds.clear();
      const tail = stderr.trim();
      const err = new Error(tail ? `${reason}: ${tail}` : reason);
      for (const p of worker.pending.values()) p.reject(err);
      worker.pending.clear();
      if (this.worker === worker) this.worker = null;
    };
    child.on("error", (err) => onGone(`sandbox: the file helper could not start (${err.message})`));
    child.on("close", (code, signal) =>
      onGone(`sandbox: the file helper exited (${signal ?? `code ${code}`})`),
    );
    child.stdin?.on("error", () => {
      // A helper that died mid-write closes the pipe; `close` above reports it.
    });
    // Send the deflate-packed runtime on line 1 before any JSONL request line.
    child.stdin?.write(`${PACKED_WORKER_RUNTIME}\n`);
    this.worker = worker;
    return worker;
  }

  /** Answers one request from the helper's reply. */
  private settle(
    worker: Worker,
    id: number,
    msg: { ok?: boolean; result?: unknown; error?: WireError },
  ): void {
    const cancelGrace = worker.cancelledIds.get(id);
    if (cancelGrace !== undefined) {
      clearTimeout(cancelGrace);
      worker.cancelledIds.delete(id);
    }
    const pending = worker.pending.get(id);
    if (!pending) return;
    worker.pending.delete(id);
    if (msg.ok) {
      pending.resolve(msg.result);
      return;
    }
    const error = msg.error ?? {};
    pending.reject(
      Object.assign(new Error(error.message ?? "the file helper failed"), {
        ...(error.code !== undefined && error.code !== null ? { code: error.code } : {}),
        ...(error.size !== undefined && error.size !== null ? { size: error.size } : {}),
        ...(error.secretName !== undefined && error.secretName !== null
          ? { secretName: error.secretName }
          : {}),
      }),
    );
  }

  /** Kills the helper and fails what it still owed. */
  private stop(reason: Error): void {
    const worker = this.worker;
    if (worker === null) return;
    this.worker = null;
    if (!worker.exited) {
      worker.exited = true;
      worker.child.kill("SIGKILL");
    }
    for (const timer of worker.cancelledIds.values()) clearTimeout(timer);
    worker.cancelledIds.clear();
    for (const p of worker.pending.values()) p.reject(reason);
    worker.pending.clear();
  }
}

interface WireError {
  code?: string | null;
  message?: string | null;
  size?: number | null;
  secretName?: string | null;
}

function abortError(): Error {
  return Object.assign(new Error("aborted"), { name: "AbortError" });
}

/** Spawns the helper from the confiner's answer: the runner's entries over an environment that runs the desktop app's binary as Node. */
function start(confined: ConfinedSpawn): ChildProcess {
  const [program, ...args] = confined.argv;
  if (program === undefined) throw new Error("sandbox: the confiner returned an empty argv");
  return spawn(program, args, {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", ...confined.env },
  });
}
