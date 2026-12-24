import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, statSync } from "node:fs";
import { release, tmpdir } from "node:os";
import { join, posix, win32 } from "node:path";

// Resolve only absolute PATH entries. An Agent workspace must never supply a local dsh.cmd.
export function launcher(platform, arch, kernel, env, isFile) {
  const windows = platform === "win32";
  if (
    windows
      ? arch !== "x64" || !(Number(kernel.split(".")[2]) >= 22000)
      : platform !== "darwin" || !(Number(kernel.split(".")[0]) >= 23)
  ) {
    throw new Error(
      "DSH Computer Use needs macOS 14+ or native Windows 11 x64. Linux and WSL are unsupported.",
    );
  }
  const path = windows ? win32 : posix;
  const dirs = (env.PATH ?? "").split(path.delimiter);
  // Finder-launched desktop apps can have a minimal PATH.
  if (!windows) dirs.push("/usr/local/bin", "/opt/homebrew/bin");
  for (const dir of dirs) {
    if (windows ? !/^[A-Za-z]:[\\/]/.test(dir) : !path.isAbsolute(dir)) continue;
    for (const name of windows ? ["dsh.exe", "dsh.cmd"] : ["dsh"]) {
      const file = path.join(dir, name);
      if (!isFile(file)) continue;
      if (name === "dsh.cmd") {
        // Run the fixed shim name from its own directory. No model or PATH text enters cmd.
        return {
          file: path.join(env.SYSTEMROOT, "System32", "cmd.exe"),
          cwd: dir,
          args: ["/d", "/v:off", "/c", ".\\dsh.cmd", "--profile", "cua-mcp"],
        };
      }
      return { file, args: ["--profile", "cua-mcp"] };
    }
  }
  throw new Error(
    "Install the dsh command from DeepSeek Harness, check dsh --version, then restart PenguinHarness.",
  );
}

let home;
export function cleanupDsh() {
  if (!home) return;
  rmSync(home, { recursive: true, force: true, maxRetries: 3 });
  home = undefined;
}

export function launchDsh() {
  const command = launcher(process.platform, process.arch, release(), process.env, (file) =>
    statSync(file, { throwIfNoEntry: false })?.isFile(),
  );
  // Never inherit the operator's DSH profile, saved grants, sandbox settings or workspace.
  home = mkdtempSync(join(tmpdir(), "penguin-dsh-cua-"));
  const workspace = join(home, "workspace");
  mkdirSync(workspace, { mode: 0o700 });
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !/^DSH_/i.test(key)),
  );
  return spawn(command.file, command.args, {
    cwd: command.cwd ?? home,
    env: { ...env, DSH_HOME: home, DSH_CUA_WORKSPACE: workspace, DSH_CUA_CONSENT: "elicit" },
    windowsHide: true,
    stdio: "pipe",
  });
}
