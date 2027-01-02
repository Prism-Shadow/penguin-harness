// The one command a background agent works with: `<look folder>/look` runs look.mjs on that folder,
// `<look folder>/dig` runs dig.mjs. A launcher keeps the command short, and runs on the interpreter
// this hook runs on: in the desktop app that is Electron, and there may be no `node` on PATH.
//
// On Windows it depends on `shell`, where the command is typed. Git Bash takes the same shell
// script as elsewhere. Only PowerShell gets a .cmd file, since a .ps1 may be forbidden: cmd.exe,
// which runs it, loses a path with a space when Bash calls it, and reads `&` or `|` in an argument
// as an operator, so the harness refuses those (core's hooks/confined-subagent.ts).
import fs from "node:fs";
import path from "node:path";
import { visiblePath } from "./files.mjs";

const byCmd = (shell) =>
  process.platform === "win32" && ["powershell", "pwsh", "cmd"].includes(shell);

/** Writes the launcher into `dir`; what is returned runs it, as it is typed in `shell`. */
export function writeLauncher(dir, name, shell) {
  const argv = [process.execPath, path.join(import.meta.dirname, `${name}.mjs`), dir];
  if (byCmd(shell)) {
    const file = path.join(dir, `${name}.cmd`);
    const line = argv.map((a) => `"${a.replaceAll("%", "%%")}"`).join(" ");
    fs.writeFileSync(
      file,
      `@set ELECTRON_RUN_AS_NODE=1\r\n@set NODE_USE_ENV_PROXY=1\r\n@${line} %*\r\n`,
    );
    return `${shell === "cmd" ? "" : "& "}"${visiblePath(file)}"`;
  }
  const file = path.join(dir, name);
  const line = argv.map((a) => `'${visiblePath(a).replaceAll("'", "'\\''")}'`).join(" ");
  // Git Bash would otherwise turn an argument such as "/api/users" into a path of its own.
  const plain = process.platform === "win32" ? "MSYS_NO_PATHCONV=1 " : "";
  fs.writeFileSync(
    file,
    `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 NODE_USE_ENV_PROXY=1 ${plain}exec ${line} "$@"\n`,
  );
  fs.chmodSync(file, 0o755);
  const shown = visiblePath(file);
  return /^[\w@%+=:,./-]+$/.test(shown) ? shown : `"${shown}"`;
}

/** What the agent is told of writing arguments in `shell`. */
export const argumentRule = (shell) =>
  byCmd(shell)
    ? " None of these may stand in an argument, so leave the query part of an address away: & | < > ^ % !"
    : "";
