/**
 * One child process an install runs (npm and whatever its scripts start), stoppable as a whole
 * tree (05 「安装从不卡住 › 中途取消」).
 *
 * `runChild` is `execFile` with two differences. Its output and failure have the same shape —
 * stdout and stderr as text, a non-zero exit rejects with `code` and `stderr`, `killed` when the
 * window ran out — so npm's callers read it as they read execFile. But when the install it runs
 * for is cancelled (install-cancel.ts), the child is stopped with everything it started, and the
 * promise settles only once they have exited, so the rollback that follows never races a
 * process still writing into the prefix:
 *
 * - POSIX: a cancellable child starts in its own process group (`detached`), and the whole group
 *   gets `SIGKILL` — once on cancel, and again after the leader exits for any straggler.
 * - Windows: `taskkill /pid <pid> /T /F` ends the child and every process under it (npm runs as
 *   `cmd.exe /d /s /c npm …`, so the tree is cmd → node → the scripts).
 *
 * The window (`timeout`) stops the tree the same way, which execFile does not: it kills the
 * direct child alone, and a script it started keeps the pipes, and the install, open.
 */
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { InstallCancelled, installSignal } from "./install-cancel.js";

export interface RunChildOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  /** Milliseconds before the tree is stopped and the run fails with `killed`; 0 = none. */
  timeout?: number;
  /** Bytes of stdout or stderr past which the tree is stopped and the run fails. */
  maxBuffer?: number;
  /** Cancels the run; the install's own signal (install-cancel.ts) when not given. */
  signal?: AbortSignal | undefined;
  /** Pass arguments verbatim on Windows (required for escaped cmd.exe /d /s /c lines). */
  windowsVerbatimArguments?: boolean;
}

/** A child that did not finish well: its exit code, what it said, and whether a window ended it. */
export interface ChildFailure extends Error {
  code?: number | string;
  signal?: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  /** The window ran out and the tree was stopped. */
  killed: boolean;
}

/** How long a stopped tree's pipes may stay open after its leader exited (a detached grandchild). */
const PIPE_GRACE_MS = 2_000;

/** Ends a child and every process it started; resolves once the stop has been sent. */
export async function killTree(child: ChildProcess): Promise<void> {
  const pid = child.pid;
  if (pid === undefined) return;
  if (process.platform === "win32") {
    await new Promise<void>((resolve) => {
      execFile("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true }, () =>
        resolve(),
      );
    });
    // taskkill finds no process once the child has gone by itself; the handle is then dead too.
    if (child.exitCode === null && child.signalCode === null) child.kill();
    return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // Not a group leader (not started detached), or the group has gone: the child alone.
    child.kill("SIGKILL");
  }
}

/** The POSIX group's stragglers, after the leader exited; nothing on Windows (taskkill /T did it). */
function killGroup(pid: number | undefined) {
  if (pid === undefined || process.platform === "win32") return;
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // ESRCH: nothing is left in the group.
  }
}

export function runChild(
  file: string,
  args: readonly string[],
  options: RunChildOptions = {},
): Promise<{ stdout: string; stderr: string }> {
  const signal = options.signal ?? installSignal();
  if (signal?.aborted === true) return Promise.reject(new InstallCancelled());
  const cancellable = signal !== undefined;
  return new Promise((resolve, reject) => {
    const child = spawn(file, [...args], {
      cwd: options.cwd,
      env: options.env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      ...(options.windowsVerbatimArguments === true ? { windowsVerbatimArguments: true } : {}),
      // Its own process group, so a cancel reaches its scripts too (POSIX; see the header).
      detached: cancellable && process.platform !== "win32",
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let outBytes = 0;
    let errBytes = 0;
    let stopped: "cancel" | "timeout" | "buffer" | null = null;
    let exited = false;
    let stopping: Promise<void> | null = null;
    const stop = (why: "cancel" | "timeout" | "buffer") => {
      if (stopped !== null || exited) return;
      stopped = why;
      stopping = killTree(child);
    };
    const onAbort = () => stop("cancel");
    signal?.addEventListener("abort", onAbort, { once: true });
    const timer =
      options.timeout !== undefined && options.timeout > 0
        ? setTimeout(() => stop("timeout"), options.timeout)
        : undefined;
    const cap = options.maxBuffer ?? Infinity;
    child.stdout!.on("data", (chunk: Buffer) => {
      outBytes += chunk.length;
      if (outBytes > cap) stop("buffer");
      else out.push(chunk);
    });
    child.stderr!.on("data", (chunk: Buffer) => {
      errBytes += chunk.length;
      if (errBytes > cap) stop("buffer");
      else err.push(chunk);
    });
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      fn();
    };
    child.on("error", (e) => {
      finish(() => reject(stopped === "cancel" ? new InstallCancelled() : e));
    });
    let graceTimer: ReturnType<typeof setTimeout> | undefined;
    child.on("exit", () => {
      exited = true;
      if (stopped !== null) {
        killGroup(child.pid);
        // A grandchild that left the group may hold the pipes open: do not wait on it for ever.
        graceTimer = setTimeout(() => {
          child.stdout?.destroy();
          child.stderr?.destroy();
        }, PIPE_GRACE_MS);
      }
    });
    child.on("close", (code, sig) => {
      if (graceTimer !== undefined) clearTimeout(graceTimer);
      const stdout = Buffer.concat(out).toString("utf8");
      const stderr = Buffer.concat(err).toString("utf8");
      void Promise.resolve(stopping).then(() =>
        finish(() => {
          if (stopped === "cancel") return reject(new InstallCancelled());
          if (stopped === null && code === 0) return resolve({ stdout, stderr });
          const failure = new Error(
            stopped === "timeout"
              ? `${file} did not finish within ${Math.round((options.timeout ?? 0) / 1000)} s`
              : stopped === "buffer"
                ? `${file} wrote more than ${cap} bytes`
                : `Command failed: ${[file, ...args].join(" ")}\n${stderr}`,
          ) as ChildFailure;
          if (code !== null) failure.code = code;
          failure.signal = sig;
          failure.stdout = stdout;
          failure.stderr = stderr;
          failure.killed = stopped === "timeout";
          reject(failure);
        }),
      );
    });
  });
}
