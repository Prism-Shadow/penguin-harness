import { describe, expect, it } from "vitest";
import {
  belongsToInstall,
  installScopeOf,
  listProcesses,
  parseDarwinPs,
  parseWin32Processes,
  windowsPowerShellEnv,
  windowsPowerShellPath,
} from "../src/process-table.js";
import type { InstallScope, ProcessInfo, ProcessListIo } from "../src/process-table.js";
import { classifyTaskkillError, windowsTaskkillPath } from "../src/process-signals.js";

/**
 * Which processes the update has to stop: those running from the files it replaces.
 *
 * - Given the app's executable on each platform, the scope is the bundle the updater replaces:
 *   the outermost `.app` on macOS (also from a helper), the install directory on Windows, the
 *   AppImage file when the app runs as one, the unpacked directory otherwise.
 * - A process belongs when its executable, or else its absolute argv[0], is inside the scope —
 *   including paths with spaces; a sibling whose name only starts with the bundle's
 *   (`PenguinHarness.app2`), another copy of the app, a bare `penguin` on PATH and a process
 *   with no readable path never do. Squirrel's ShipIt inside the bundle is the updater itself.
 * - Windows paths match case-insensitively with either slash.
 * - In the AppImage form a process belongs when it runs from our mount, carries our APPIMAGE,
 *   or is the AppImage runtime of our file; another AppImage does not.
 * - The macOS `ps` table, Windows' CIM JSON (one object or an array, nulls included) and
 *   Linux's /proc (a `)` inside the process name, unreadable fields, a vanished process, a
 *   replaced executable) all read back as the same process records.
 */

const BUNDLE = "/Applications/PenguinHarness.app";
const MAC_SCOPE: InstallScope = { kind: "dir", dir: BUNDLE, caseInsensitive: false };
const WIN_DIR = "C:\\Users\\Wei\\AppData\\Local\\Programs\\PenguinHarness";
const WIN_SCOPE: InstallScope = { kind: "dir", dir: WIN_DIR, caseInsensitive: true };

function proc(
  command: string,
  exe: string | null = null,
  extra: Partial<ProcessInfo> = {},
): ProcessInfo {
  return { pid: 10, ppid: 1, exe, command, ...extra };
}

describe("installScopeOf", () => {
  it("is the app bundle on macOS, also when asked from a helper inside it", () => {
    const main = `${BUNDLE}/Contents/MacOS/PenguinHarness`;
    const helper = `${BUNDLE}/Contents/Frameworks/PenguinHarness Helper.app/Contents/MacOS/PenguinHarness Helper`;
    for (const execPath of [main, helper]) {
      expect(installScopeOf({ platform: "darwin", execPath, env: {} })).toEqual(MAC_SCOPE);
    }
  });

  it("is the install directory on Windows, compared without case", () => {
    expect(
      installScopeOf({ platform: "win32", execPath: `${WIN_DIR}\\PenguinHarness.exe`, env: {} }),
    ).toEqual(WIN_SCOPE);
  });

  it("is the AppImage file when the app runs as one, the unpacked directory otherwise", () => {
    const env = {
      APPIMAGE: "/home/wei/Apps/PenguinHarness.AppImage",
      APPDIR: "/tmp/.mount_PenguiA1",
    };
    expect(
      installScopeOf({ platform: "linux", execPath: "/tmp/.mount_PenguiA1/penguin-harness", env }),
    ).toEqual({ kind: "appimage", appImage: env.APPIMAGE, appDir: env.APPDIR });
    expect(
      installScopeOf({
        platform: "linux",
        execPath: "/opt/PenguinHarness/penguin-harness",
        env: {},
      }),
    ).toEqual({ kind: "dir", dir: "/opt/PenguinHarness", caseInsensitive: false });
  });
});

describe("belongsToInstall", () => {
  it("a macOS process whose argv[0] is inside the bundle belongs, spaces in the path included", () => {
    const spaced: InstallScope = {
      kind: "dir",
      dir: "/Applications/Penguin Harness.app",
      caseInsensitive: false,
    };
    expect(
      belongsToInstall(
        proc(
          "/Applications/Penguin Harness.app/Contents/MacOS/Penguin Harness /Applications/Penguin Harness.app/Contents/Resources/app/dist/cli.js server",
        ),
        spaced,
      ),
    ).toBe(true);
    expect(
      belongsToInstall(proc(`${BUNDLE}/Contents/Resources/git/bin/git status`), MAC_SCOPE),
    ).toBe(true);
  });

  it.each([
    [
      "a sibling whose name only starts with the bundle's",
      `/Applications/PenguinHarness.app2/Contents/MacOS/PenguinHarness`,
    ],
    [
      "another copy of the app",
      `/Users/wei/Applications/PenguinHarness.app/Contents/MacOS/PenguinHarness`,
    ],
    ["a penguin started by name from PATH", "penguin server"],
    [
      "a node running the npm CLI",
      "/opt/homebrew/bin/node /opt/homebrew/lib/node_modules/@prismshadow/penguin-cli/dist/cli.js server",
    ],
    ["a process whose command line is unreadable", ""],
    [
      "the updater itself",
      `${BUNDLE}/Contents/Frameworks/Squirrel.framework/Resources/ShipIt com.prismshadow.penguin.ShipIt`,
    ],
  ])("%s does not belong", (_name, command) => {
    expect(belongsToInstall(proc(command), MAC_SCOPE)).toBe(false);
  });

  it("the executable path decides when the platform gives one, whatever the command line says", () => {
    const linux: InstallScope = { kind: "dir", dir: "/opt/PenguinHarness", caseInsensitive: false };
    expect(
      belongsToInstall(proc("penguin server", "/opt/PenguinHarness/penguin-harness"), linux),
    ).toBe(true);
    expect(
      belongsToInstall(proc("/opt/PenguinHarness/penguin-harness", "/usr/bin/bash"), linux),
    ).toBe(false);
  });

  it("Windows paths match without case and with either slash; a sibling directory does not", () => {
    const lowerForward =
      "c:/users/wei/appdata/local/programs/penguinharness/resources/git/usr/bin/sh.exe";
    expect(belongsToInstall(proc("sh.exe -c ls", lowerForward), WIN_SCOPE)).toBe(true);
    expect(
      belongsToInstall(
        proc(`"${WIN_DIR.toUpperCase()}\\PenguinHarness.exe" --type=gpu-process`),
        WIN_SCOPE,
      ),
    ).toBe(true);
    expect(belongsToInstall(proc("x", `${WIN_DIR}2\\PenguinHarness.exe`), WIN_SCOPE)).toBe(false);
    expect(belongsToInstall(proc("x", "C:\\Program Files\\nodejs\\node.exe"), WIN_SCOPE)).toBe(
      false,
    );
  });

  it("in the AppImage form, our mount, our APPIMAGE and our runtime belong; another AppImage does not", () => {
    const scope: InstallScope = {
      kind: "appimage",
      appImage: "/home/wei/Apps/PenguinHarness.AppImage",
      appDir: "/tmp/.mount_PenguiA1",
    };
    expect(belongsToInstall(proc("x", "/tmp/.mount_PenguiA1/penguin-harness"), scope)).toBe(true);
    // The `penguin` wrapper runs the same AppImage, which mounts it again under a new directory.
    expect(
      belongsToInstall(
        proc("x", "/tmp/.mount_PenguiB2/penguin-harness", { appImage: scope.appImage }),
        scope,
      ),
    ).toBe(true);
    expect(belongsToInstall(proc("x", scope.appImage), scope)).toBe(true);
    expect(
      belongsToInstall(
        proc("x", "/tmp/.mount_OtherC3/other", { appImage: "/home/wei/Apps/Other.AppImage" }),
        scope,
      ),
    ).toBe(false);
  });
});

describe("parsers", () => {
  it("the macOS ps table keeps full command lines, spaces in paths included", () => {
    const text = [
      "    1     0 /sbin/launchd",
      "  812     1 /Applications/Penguin Harness.app/Contents/MacOS/Penguin Harness --server",
      "",
      "garbage line",
    ].join("\n");
    expect(parseDarwinPs(text)).toEqual([
      { pid: 1, ppid: 0, exe: null, command: "/sbin/launchd" },
      {
        pid: 812,
        ppid: 1,
        exe: null,
        command: "/Applications/Penguin Harness.app/Contents/MacOS/Penguin Harness --server",
      },
    ]);
  });

  it("Windows CIM JSON reads the same as one object or as an array with null fields", () => {
    const one = {
      ProcessId: 4100,
      ParentProcessId: 600,
      ExecutablePath: `${WIN_DIR}\\PenguinHarness.exe`,
      CommandLine: `"${WIN_DIR}\\PenguinHarness.exe"`,
    };
    expect(parseWin32Processes(`\uFEFF${JSON.stringify(one)}\r\n`)).toEqual([
      {
        pid: 4100,
        ppid: 600,
        exe: `${WIN_DIR}\\PenguinHarness.exe`,
        command: `"${WIN_DIR}\\PenguinHarness.exe"`,
      },
    ]);
    const many = [
      one,
      { ProcessId: 4, ParentProcessId: 0, ExecutablePath: null, CommandLine: null },
    ];
    expect(parseWin32Processes(JSON.stringify(many))).toEqual([
      {
        pid: 4100,
        ppid: 600,
        exe: `${WIN_DIR}\\PenguinHarness.exe`,
        command: `"${WIN_DIR}\\PenguinHarness.exe"`,
      },
      { pid: 4, ppid: 0, exe: null, command: "" },
    ]);
    expect(parseWin32Processes("")).toEqual([]);
  });
});

/** A fake machine for the listers: files by path, plus the programs it can run. */
function fakeIo(
  files: Record<string, string | Error>,
  programs: Record<string, string> = {},
): Partial<ProcessListIo> {
  const read = async (file: string): Promise<string> => {
    const value = files[file];
    if (value === undefined) throw Object.assign(new Error(`ENOENT: ${file}`), { code: "ENOENT" });
    if (value instanceof Error) throw value;
    return value;
  };
  return {
    readdir: async () =>
      [...new Set(Object.keys(files).map((f) => f.split("/")[2] ?? ""))].concat([
        "self",
        "meminfo",
      ]),
    readFile: read,
    readlink: read,
    // Only the programs named answer, so a lister asking the wrong one fails the test.
    execFile: async (file) => {
      const out = programs[file];
      if (out === undefined) throw new Error(`no such program ${file}`);
      return out;
    },
  };
}

const EACCES = Object.assign(new Error("EACCES"), { code: "EACCES" });

describe("listProcesses", () => {
  it("reads Linux /proc: a `)` in the name, unreadable fields and a replaced executable", async () => {
    const io = fakeIo({
      "/proc/4242/stat": "4242 (weird) (name) S 77 4242 4242 0 -1 4194560",
      "/proc/4242/exe": "/tmp/.mount_PenguiA1/penguin-harness (deleted)",
      "/proc/4242/cmdline": "/tmp/.mount_PenguiA1/penguin-harness\0server\0--port\0\0",
      "/proc/4242/environ": "HOME=/home/wei\0APPIMAGE=/home/wei/Apps/PenguinHarness.AppImage\0",
      // Another user's process: the stat is world-readable, the rest is not.
      "/proc/900/stat": "900 (sshd) S 1 900 900 0 -1 4194560",
      "/proc/900/exe": EACCES,
      "/proc/900/cmdline": "sshd: wei\0",
      "/proc/900/environ": EACCES,
      // Exited between the directory listing and the reads.
      "/proc/31337/stat": Object.assign(new Error("ENOENT"), { code: "ENOENT" }),
    });
    const procs = await listProcesses({ platform: "linux", io });
    expect(procs.sort((a, b) => a.pid - b.pid)).toEqual([
      { pid: 900, ppid: 1, exe: null, command: "sshd: wei", appImage: null },
      {
        pid: 4242,
        ppid: 77,
        exe: "/tmp/.mount_PenguiA1/penguin-harness",
        command: "/tmp/.mount_PenguiA1/penguin-harness server --port",
        appImage: "/home/wei/Apps/PenguinHarness.AppImage",
      },
    ]);
  });

  it("asks ps on macOS and CIM on Windows, and reads their answers", async () => {
    const mac = fakeIo(
      {},
      { ps: "  812     1 /Applications/PenguinHarness.app/Contents/MacOS/PenguinHarness\n" },
    );
    expect(await listProcesses({ platform: "darwin", io: mac })).toEqual([
      {
        pid: 812,
        ppid: 1,
        exe: null,
        command: "/Applications/PenguinHarness.app/Contents/MacOS/PenguinHarness",
      },
    ]);

    const row = { ProcessId: 7, ParentProcessId: 1, ExecutablePath: null, CommandLine: null };
    let winCall: {
      file: string;
      args: readonly string[];
      env: NodeJS.ProcessEnv | undefined;
    } | null = null;
    const win: Partial<ProcessListIo> = {
      execFile: async (file, args, options) => {
        winCall = { file, args, env: options?.env };
        return JSON.stringify(row);
      },
    };
    expect(await listProcesses({ platform: "win32", io: win })).toEqual([
      { pid: 7, ppid: 1, exe: null, command: "" },
    ]);
    expect(winCall).not.toBeNull();
    expect(winCall!.file).toBe(windowsPowerShellPath());
    expect(winCall!.args.slice(0, 5)).toEqual([
      "-NoProfile",
      "-NonInteractive",
      "-InputFormat",
      "None",
      "-Command",
    ]);
    expect(winCall!.args[5]).toContain("$ErrorActionPreference = 'Stop'");
    expect(winCall!.args[5]).toContain("$ProgressPreference = 'SilentlyContinue'");
    expect(winCall!.env?.PSModulePath).toBe("");
  });

  it("matches Win32 extended-length paths and cleans PSModulePath variants", () => {
    expect(belongsToInstall(proc("x", `\\\\?\\${WIN_DIR}\\PenguinHarness.exe`), WIN_SCOPE)).toBe(
      true,
    );
    const cleaned = windowsPowerShellEnv({
      PATH: "C:\\Windows\\System32",
      psmodulepath: "C:\\Program Files\\PowerShell\\7\\Modules",
      PSModulePath: "C:\\Other",
    });
    expect(cleaned.PSModulePath).toBe("");
    expect(cleaned.psmodulepath).toBeUndefined();
    expect(windowsPowerShellPath({ SystemRoot: "D:\\Win" })).toBe(
      "D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
    );
    expect(windowsTaskkillPath({ SystemRoot: "D:\\Win" })).toBe("D:\\Win\\System32\\taskkill.exe");
  });

  it("classifies taskkill errors via direct SIGKILL fallback", () => {
    expect(classifyTaskkillError(42, null)).toBe("sent");
    expect(classifyTaskkillError(42, Object.assign(new Error("gone"), { code: 128 }))).toBe("gone");
    const exit1 = Object.assign(new Error("child exited"), { code: 1 });
    expect(classifyTaskkillError(42, exit1, () => "sent")).toBe("sent");
    expect(classifyTaskkillError(42, exit1, () => "gone")).toBe("gone");
    expect(classifyTaskkillError(42, exit1, () => "denied")).toBe("denied");
  });
});
