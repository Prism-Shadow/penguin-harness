/**
 * The restore steps over the desktop shell's shell-step bridge (plugins/backup/src/web/
 * restore-bridge.ts), against a fake of that bridge: the shell's dialog answers a token, and the
 * shell runs `penguin backup restore` on it.
 *
 * - Choosing a backup opens the shell's dialog for backup files, dry-runs the command on the token
 *   it answered and gives the plan under the file's name; the shell is left idle.
 * - A file the command refuses gives its error, and starting a restore afterwards runs nothing.
 * - Starting runs the command on the same token with the server stopped, the passphrase piped in
 *   (never an argument), each Workspace's place as `--map`, and `--yes`; skipping the secrets
 *   says `--no-secrets` and pipes nothing.
 * - The run's events read as the restore's steps, its result as the report; a dry run's end reads
 *   as no restore at all.
 */
// The face's host first: the bridge reads the plugin's strings through it.
import "@prismshadow/penguin-web/test/plugin-host";
import { describe, expect, it } from "vitest";
import type { RestorePlanView } from "../../src/types";
import {
  restoreBridgeOver,
  type RestoreRunState,
  type ShellStepBridge,
  type ShellStepState,
} from "../../src/web/restore-bridge";

const PLAN: RestorePlanView = {
  createdAt: "2026-12-12T09:30:00.000Z",
  source: {
    os: "win32",
    arch: "x64",
    root: "C:\\Users\\ana\\.penguin\\data",
    home: "C:\\Users\\ana",
  },
  version: "1.3.0",
  appVersion: "1.3.0",
  versionDiffers: false,
  counts: { projects: 2, agents: 3, sessions: 40 },
  bytes: 1000,
  secrets: true,
  existing: "fresh",
  aside: "/home/ana/.penguin/data.before-restore-20261214-083012",
  root: "/home/ana/.penguin/data",
  workspaces: [
    { from: "C:\\Users\\ana\\code\\site", suggested: "/home/ana/code/site", packed: false },
  ],
};

type RunRequest = Parameters<ShellStepBridge["run"]>[0];

/** The shell: its dialog answers `picked`, and each run ends as `answer` says. */
function fakeShell(answer: (req: RunRequest) => ShellStepState[]) {
  const listeners = new Set<(state: ShellStepState) => void>();
  let current: ShellStepState = { phase: "idle" };
  const shell = {
    runs: [] as RunRequest[],
    dialogs: [] as unknown[],
    resets: 0,
    picked: { token: "t-1", name: "backup-2026-12-12.tar.gz", bytes: 1000 } as {
      token: string;
      name: string;
      bytes: number;
    } | null,
    chooseFile: async (req: unknown) => {
      shell.dialogs.push(req);
      return shell.picked;
    },
    chooseFolder: async () => null,
    run: (req: RunRequest) => {
      shell.runs.push(req);
      for (const state of answer(req)) shell.push(state);
    },
    state: async () => current,
    reset: () => {
      shell.resets += 1;
      current = { phase: "idle" };
    },
    onUpdate: (listener: (state: ShellStepState) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    push: (state: ShellStepState) => {
      current = state;
      for (const listener of [...listeners]) listener(state);
    },
  };
  return shell satisfies ShellStepBridge;
}

/** A command that answers a dry run with the plan, and a restore with events and the report. */
const restoring = (req: RunRequest): ShellStepState[] =>
  req.args?.includes("--dry-run")
    ? [{ phase: "running" }, { phase: "done", result: { plan: PLAN } }]
    : [
        { phase: "stopping" },
        { phase: "running", event: { step: "unpack", bytesRead: 10, totalBytes: 100 } },
        { phase: "running", event: { step: "replace" } },
        { phase: "starting" },
        { phase: "done", result: { report: { restoredAt: "2026-12-14T10:00:00.000Z" } } },
      ];

describe("the restore steps over the shell's bridge", () => {
  it("chooses a backup in the shell's dialog and gives the plan of a dry run on its token", async () => {
    const shell = fakeShell(restoring);
    const bridge = restoreBridgeOver(shell);
    const choice = await bridge.chooseBackup();
    expect(shell.dialogs).toEqual([
      { filters: [{ name: expect.any(String), extensions: ["gz", "tgz"] }] },
    ]);
    expect(shell.runs).toEqual([{ command: "backup restore", file: "t-1", args: ["--dry-run"] }]);
    expect(choice).toEqual({ ok: true, file: "backup-2026-12-12.tar.gz", plan: PLAN });
    expect(await bridge.state()).toEqual({ phase: "idle" });
  });

  it("gives the command's refusal, and then starts nothing", async () => {
    const error = { code: "format_too_new", message: "Made by 9.0.0." };
    const shell = fakeShell(() => [{ phase: "failed", error }]);
    const bridge = restoreBridgeOver(shell);
    expect(await bridge.chooseBackup()).toEqual({
      ok: false,
      file: "backup-2026-12-12.tar.gz",
      error,
    });
    const seen: RestoreRunState[] = [];
    bridge.onUpdate((state) => seen.push(state));
    bridge.start({ passphrase: "p" });
    expect(shell.runs).toHaveLength(1);
    expect(seen).toEqual([
      { phase: "failed", error: expect.objectContaining({ code: "no_backup_chosen" }) },
    ]);
  });

  it("answers nothing when the dialog is cancelled", async () => {
    const shell = fakeShell(restoring);
    shell.picked = null;
    expect(await restoreBridgeOver(shell).chooseBackup()).toBeNull();
    expect(shell.runs).toEqual([]);
  });

  it("restores the same token with the server stopped and the passphrase piped in", async () => {
    const shell = fakeShell(restoring);
    const bridge = restoreBridgeOver(shell);
    await bridge.chooseBackup();
    const seen: RestoreRunState[] = [];
    bridge.onUpdate((state) => seen.push(state));
    bridge.start({
      passphrase: "correct horse",
      map: { "C:\\Users\\ana\\code\\site": "/home/ana/code/site", "C:\\old": null },
    });
    expect(shell.runs[1]).toEqual({
      command: "backup restore",
      file: "t-1",
      args: [
        "--map",
        "C:\\Users\\ana\\code\\site=/home/ana/code/site",
        "--map",
        "C:\\old=",
        "--yes",
      ],
      input: "correct horse",
      stopServer: true,
    });
    expect(seen).toEqual([
      { phase: "stopping" },
      { phase: "restoring", step: "unpack", bytesRead: 10, totalBytes: 100 },
      { phase: "restoring", step: "replace" },
      { phase: "starting" },
      { phase: "done", report: { restoredAt: "2026-12-14T10:00:00.000Z" } },
    ]);
  });

  it("skips the secrets without piping anything", async () => {
    const shell = fakeShell(restoring);
    const bridge = restoreBridgeOver(shell);
    await bridge.chooseBackup();
    bridge.start({ skipSecrets: true });
    expect(shell.runs[1]).toEqual({
      command: "backup restore",
      file: "t-1",
      args: ["--no-secrets", "--yes"],
      stopServer: true,
    });
  });
});
