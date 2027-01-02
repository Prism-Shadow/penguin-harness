/**
 * Which processes on this machine belong to this installation — the files the updater is
 * about to replace — and the platform listers that answer the question. ShipIt and NSIS
 * only know "a process running this executable / with this name"; before an update the
 * shell has to find every process of the bundle itself and ask it to stop (see
 * update-drain.ts and the design's 「安装前清场」).
 *
 * The one rule: a process belongs only when its executable path is inside the bundle. Never
 * by name, never by pattern — a `penguin` from npm, a source checkout or another copy of the
 * app is somebody else's and is never touched.
 *
 * Parsing and matching are pure; the listers take their fs and exec functions injected, so
 * every branch unit-tests on any host without touching the real process table. No Electron
 * import.
 */
import { execFile as nodeExecFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export interface ProcessInfo {
  pid: number;
  ppid: number | null;
  /** Absolute executable path when the platform tells it (Linux /proc/<pid>/exe, Windows ExecutablePath); null otherwise. */
  exe: string | null;
  /** The full command line, for logs and error text, and for macOS matching (argv[0] is the full path). */
  command: string;
  /** Linux only: the APPIMAGE variable from /proc/<pid>/environ, when readable. */
  appImage?: string | null;
}

/** What "this installation" is: the files the updater is about to replace. */
export type InstallScope =
  | { kind: "dir"; dir: string; caseInsensitive: boolean } // macOS: the .app bundle; Windows: the install dir; other Linux: the unpacked dir
  | { kind: "appimage"; appImage: string; appDir: string | null };

/**
 * The scope of the running app. macOS: the outermost `<name>.app` around `execPath` (a
 * helper's own `.app` sits inside the main bundle, and the main bundle is what ShipIt
 * replaces). Windows: the install directory. Linux: the AppImage file when the app runs as
 * one, otherwise the unpacked directory.
 */
export function installScopeOf(opts: {
  platform: NodeJS.Platform;
  execPath: string;
  env: NodeJS.ProcessEnv;
}): InstallScope {
  const { platform, execPath, env } = opts;
  if (platform === "win32") {
    return { kind: "dir", dir: path.win32.dirname(execPath), caseInsensitive: true };
  }
  if (platform === "darwin") {
    const parts = execPath.split("/");
    const bundle = parts.findIndex((part) => part.endsWith(".app"));
    const dir = bundle > 0 ? parts.slice(0, bundle + 1).join("/") : path.posix.dirname(execPath);
    return { kind: "dir", dir, caseInsensitive: false };
  }
  if (platform === "linux" && env.APPIMAGE) {
    return { kind: "appimage", appImage: env.APPIMAGE, appDir: env.APPDIR || null };
  }
  return { kind: "dir", dir: path.posix.dirname(execPath), caseInsensitive: false };
}

/** A Windows path (drive letter or UNC): separators are normalised to `\`. */
function isWindowsPath(p: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(p) || p.startsWith("\\\\");
}

function stripWindowsExtendedPrefix(p: string): string {
  if (/^\\\\\?\\UNC\\/i.test(p)) return `\\\\${p.slice(8)}`;
  if (/^\\\\\?\\[A-Za-z]:\\/.test(p)) return p.slice(4);
  return p;
}

function normalise(p: string, windows: boolean, caseInsensitive: boolean): string {
  const slashed = windows ? stripWindowsExtendedPrefix(p).replace(/\//g, "\\") : p;
  return caseInsensitive ? slashed.toLowerCase() : slashed;
}

/**
 * Whether `target` is `dir` itself or under `dir + sep`. A bare prefix is not enough:
 * `/Applications/PenguinHarness.app2/…` is not inside `/Applications/PenguinHarness.app`.
 * `target` may carry trailing arguments (a command line whose argv[0] has spaces cannot be
 * split reliably), which a prefix test over `dir + sep` tolerates.
 */
function isInside(target: string, dir: string, caseInsensitive: boolean): boolean {
  const windows = isWindowsPath(dir);
  const sep = windows ? "\\" : "/";
  let base = normalise(dir, windows, caseInsensitive);
  while (base.length > 1 && base.endsWith(sep) && !/^[a-z]:\\$/i.test(base)) {
    base = base.slice(0, -1);
  }
  const t = normalise(target, windows, caseInsensitive);
  return t === base || t.startsWith(base.endsWith(sep) ? base : base + sep);
}

/**
 * The path a process runs from: its executable when the platform tells it, otherwise the
 * front of its command line — the quoted argv[0] (Windows quotes paths with spaces), or the
 * whole line, whose prefix is argv[0]. Null when neither starts with an absolute path.
 */
function runPathOf(proc: ProcessInfo): string | null {
  if (proc.exe) return proc.exe;
  const command = proc.command.trimStart();
  if (command.startsWith('"')) {
    const end = command.indexOf('"', 1);
    return end > 1 ? command.slice(1, end) : null;
  }
  if (command.startsWith("/") || isWindowsPath(command)) return command;
  return null;
}

/**
 * Squirrel.Mac's ShipIt runs from inside the bundle it is about to replace
 * (`Contents/Frameworks/Squirrel.framework/Resources/ShipIt`): it is the updater, not a
 * process to stop before it.
 */
function isMacUpdater(runPath: string, bundle: string): boolean {
  return (
    bundle.endsWith(".app") &&
    isInside(runPath, `${bundle}/Contents/Frameworks/Squirrel.framework`, false)
  );
}

/** Whether `proc` runs from the files `scope` names. */
export function belongsToInstall(proc: ProcessInfo, scope: InstallScope): boolean {
  if (scope.kind === "appimage") {
    if (proc.appImage && proc.appImage === scope.appImage) return true;
    const runPath = runPathOf(proc);
    if (runPath === null) return false;
    // The AppImage runtime itself (it keeps the mount alive) runs the file directly.
    if (runPath === scope.appImage) return true;
    return scope.appDir !== null && isInside(runPath, scope.appDir, false);
  }
  const runPath = runPathOf(proc);
  if (runPath === null) return false;
  if (!isInside(runPath, scope.dir, scope.caseInsensitive)) return false;
  return !isMacUpdater(runPath, scope.dir);
}

/** Output of `ps -axww -o pid=,ppid=,args=`: one process per line, argv joined by spaces. */
export function parseDarwinPs(text: string): ProcessInfo[] {
  const out: ProcessInfo[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(\d+)\s+(\d+)\s?(.*)$/.exec(line);
    if (!m) continue;
    out.push({ pid: Number(m[1]), ppid: Number(m[2]), exe: null, command: (m[3] ?? "").trim() });
  }
  return out;
}

interface Win32ProcessRow {
  ProcessId?: unknown;
  ParentProcessId?: unknown;
  ExecutablePath?: unknown;
  CommandLine?: unknown;
}

/**
 * Output of `Get-CimInstance Win32_Process | Select-Object … | ConvertTo-Json -Compress`:
 * one object when a single process matched, an array otherwise; ExecutablePath and
 * CommandLine are null for processes the caller may not inspect. Throws on text that is not
 * JSON.
 */
export function parseWin32Processes(json: string): ProcessInfo[] {
  const text = json.replace(/^﻿/, "").trim();
  if (text === "") return [];
  const parsed = JSON.parse(text) as unknown;
  const rows: unknown[] = Array.isArray(parsed) ? parsed : [parsed];
  const out: ProcessInfo[] = [];
  for (const row of rows) {
    if (typeof row !== "object" || row === null) continue;
    const r = row as Win32ProcessRow;
    if (typeof r.ProcessId !== "number") continue;
    out.push({
      pid: r.ProcessId,
      ppid: typeof r.ParentProcessId === "number" ? r.ParentProcessId : null,
      exe:
        typeof r.ExecutablePath === "string" && r.ExecutablePath !== "" ? r.ExecutablePath : null,
      command: typeof r.CommandLine === "string" ? r.CommandLine : "",
    });
  }
  return out;
}

/** The parent pid from /proc/<pid>/stat: the field after the `(comm)` group, whose name may hold spaces and parentheses. */
function parseLinuxStatPpid(stat: string): number | null {
  const close = stat.lastIndexOf(")");
  if (close < 0) return null;
  const ppid = Number(
    stat
      .slice(close + 1)
      .trim()
      .split(/\s+/)[1],
  );
  return Number.isInteger(ppid) ? ppid : null;
}

/** The functions the listers read the machine through; tests pass fakes. */
export interface ProcessListIo {
  readdir(dir: string): Promise<string[]>;
  readFile(file: string): Promise<string>;
  readlink(file: string): Promise<string>;
  /** Runs a program and resolves with its stdout; rejects when it fails. */
  execFile(
    file: string,
    args: readonly string[],
    options?: { env?: NodeJS.ProcessEnv },
  ): Promise<string>;
}

/** Absolute path to Windows PowerShell 5.1 under SystemRoot. */
export function windowsPowerShellPath(env: NodeJS.ProcessEnv = process.env): string {
  const systemRoot = env.SystemRoot || "C:\\Windows";
  return path.win32.join(systemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
}

/**
 * Strips every case-variant of `PSModulePath` and resets it to `""` so Windows PowerShell 5.1
 * does not inherit PowerShell 7 module paths that break `Get-CimInstance` (`CimCmdlets`).
 */
export function windowsPowerShellEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base };
  for (const key of Object.keys(env)) {
    if (key.toLowerCase() === "psmodulepath") delete env[key];
  }
  env.PSModulePath = "";
  return env;
}

const realIo: ProcessListIo = {
  readdir: (dir) => fs.promises.readdir(dir),
  readFile: (file) => fs.promises.readFile(file, "utf8"),
  readlink: (file) => fs.promises.readlink(file),
  execFile: (file, args, options) =>
    new Promise((resolve, reject) => {
      nodeExecFile(
        file,
        [...args],
        {
          encoding: "utf8",
          maxBuffer: 64 * 1024 * 1024,
          timeout: 15_000,
          windowsHide: true,
          ...(options?.env !== undefined ? { env: options.env } : {}),
        },
        (err, stdout) => (err ? reject(err) : resolve(stdout)),
      );
    }),
};

/** Resolves to null instead of throwing: a process may exit, or belong to another user, mid-read. */
async function orNull<T>(read: Promise<T>): Promise<T | null> {
  try {
    return await read;
  } catch {
    return null;
  }
}

async function listLinux(io: ProcessListIo): Promise<ProcessInfo[]> {
  const entries = (await orNull(io.readdir("/proc"))) ?? [];
  const pids = entries.filter((name) => /^\d+$/.test(name));
  const rows = await Promise.all(
    pids.map(async (name): Promise<ProcessInfo | null> => {
      const dir = `/proc/${name}`;
      const [stat, exe, cmdline, environ] = await Promise.all([
        orNull(io.readFile(`${dir}/stat`)),
        orNull(io.readlink(`${dir}/exe`)),
        orNull(io.readFile(`${dir}/cmdline`)),
        orNull(io.readFile(`${dir}/environ`)),
      ]);
      // Nothing readable: the process is gone, or hidden from this user.
      if (stat === null && exe === null && cmdline === null) return null;
      let appImage: string | null = null;
      if (environ !== null) {
        const entry = environ.split("\0").find((v) => v.startsWith("APPIMAGE="));
        appImage = entry ? entry.slice("APPIMAGE=".length) : null;
      }
      return {
        pid: Number(name),
        ppid: stat === null ? null : parseLinuxStatPpid(stat),
        // A replaced executable reads back as "<path> (deleted)"; the path it ran from is what counts.
        exe: exe === null ? null : exe.replace(/ \(deleted\)$/, ""),
        command: cmdline === null ? "" : cmdline.split("\0").filter(Boolean).join(" "),
        appImage,
      };
    }),
  );
  return rows.filter((row): row is ProcessInfo => row !== null);
}

/**
 * PowerShell writes in the console's code page unless told otherwise, which garbles a
 * non-ASCII install path (a per-user install under a Chinese account name) so it never
 * matches; UTF-8 output keeps the paths intact. `$ErrorActionPreference = 'Stop'` turns CIM
 * errors into a non-zero exit instead of silently returning an empty list.
 */
const WIN32_PROCESS_QUERY =
  "$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'; " +
  "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; " +
  "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,ExecutablePath,CommandLine | ConvertTo-Json -Compress";

/**
 * Every process this user can see. Linux reads /proc (any unreadable field stays unknown);
 * macOS runs `ps`; Windows asks CIM through PowerShell. Other platforms answer an empty
 * list. A failing `ps` / PowerShell rejects — the caller decides what an unknown table means.
 */
export async function listProcesses(opts: {
  platform: NodeJS.Platform;
  io?: Partial<ProcessListIo>;
}): Promise<ProcessInfo[]> {
  const io: ProcessListIo = { ...realIo, ...opts.io };
  switch (opts.platform) {
    case "linux":
      return listLinux(io);
    case "darwin":
      return parseDarwinPs(await io.execFile("ps", ["-axww", "-o", "pid=,ppid=,args="]));
    case "win32":
      return parseWin32Processes(
        await io.execFile(
          windowsPowerShellPath(),
          [
            "-NoProfile",
            "-NonInteractive",
            "-InputFormat",
            "None",
            "-Command",
            WIN32_PROCESS_QUERY,
          ],
          { env: windowsPowerShellEnv() },
        ),
      );
    default:
      return [];
  }
}
