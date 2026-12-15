/**
 * The shell's own CLI as a child process, for the shell-step bridge (shell-steps.ts): the bundled
 * `penguin` on the app's Electron runtime as Node (ELECTRON_RUN_AS_NODE), as the PATH launchers
 * run it (launcher.ts) — so it is the CLI this build ships, with the CLI modules compiled into it,
 * and no system Node is needed.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { CLI_ENTRY_RELPATH } from "./launcher.js";
import type { ShellStepCli, ShellStepCliRun } from "./shell-steps.js";

/** How much of the CLI's stderr is kept for a failure's message. */
const STDERR_KEPT = 8 * 1024;

/**
 * The CLI entry the steps run: an explicit `PENGUIN_CLI_ENTRY`, else the bundle in the app
 * directory — which a source run's build writes too (tsup.config.ts).
 */
export function shellStepCliEntry(opts: { appPath: string; env: NodeJS.ProcessEnv }): string {
  const explicit = opts.env.PENGUIN_CLI_ENTRY?.trim();
  return explicit ? explicit : path.join(opts.appPath, ...CLI_ENTRY_RELPATH.split("/"));
}

/** Runs `entry` on `execPath` as Node, one step at a time as shell-steps.ts asks. */
export function shellStepCli(opts: {
  execPath: string;
  entry: string;
  env: NodeJS.ProcessEnv;
}): ShellStepCli {
  return {
    run: (run: ShellStepCliRun) =>
      new Promise((resolve) => {
        const child = spawn(opts.execPath, [opts.entry, ...run.argv], {
          env: { ...opts.env, ...run.env, ELECTRON_RUN_AS_NODE: "1" },
          stdio: ["pipe", "pipe", "pipe"],
          windowsHide: true,
        });
        let pending = "";
        let stderr = "";
        child.stdout.setEncoding("utf8");
        child.stdout.on("data", (chunk: string) => {
          pending += chunk;
          let at = pending.indexOf("\n");
          while (at >= 0) {
            run.onLine(pending.slice(0, at).replace(/\r$/, ""));
            pending = pending.slice(at + 1);
            at = pending.indexOf("\n");
          }
        });
        child.stderr.setEncoding("utf8");
        child.stderr.on("data", (chunk: string) => {
          stderr = (stderr + chunk).slice(-STDERR_KEPT);
        });
        child.stdin.on("error", () => undefined);
        child.stdin.end(run.input ?? "");
        let settled = false;
        const finish = (code: number | null, extra = ""): void => {
          if (settled) return;
          settled = true;
          if (pending !== "") run.onLine(pending);
          resolve({ code, stderr: stderr + extra });
        };
        child.on("error", (err) => finish(null, `\n${err.message}`));
        child.on("close", (code) => finish(code));
      }),
  };
}
