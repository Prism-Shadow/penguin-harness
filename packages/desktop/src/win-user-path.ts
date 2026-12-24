/**
 * Reads the user's PATH out of the Windows registry for the `penguin` command's install
 * (cli-install.ts), which writes the value back with one entry added. So a value read wrong is a
 * PATH destroyed, and every doubt here is answered with a refusal.
 *
 * reg.exe writes in the console's code page, which on a Chinese Windows is GBK: decoded as
 * UTF-8, `D:\软件\bin` comes back as replacement characters. The console is switched to UTF-8
 * first. It is this call's own, hidden one, so no terminal of the user's changes.
 *
 * The whole key is read, not the one value: reg.exe exits with 1 for a value that is not there
 * and for a read that failed alike, while a key read in full says which of the two it is.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";

/** Runs a program to its end; rejects when it does not run or exits with an error. */
export type RunProgram = (file: string, args: string[]) => Promise<{ stdout: string }>;

const execFileAsync = promisify(execFile);
const runHidden: RunProgram = (file, args) => execFileAsync(file, args, { windowsHide: true });

export type UserPathRead =
  /** The value as stored, `%VAR%` entries unexpanded; null when the user has none. */
  { ok: true; value: string | null } | { ok: false; detail: string };

export async function readWindowsUserPath(
  run: RunProgram = runHidden,
  key = "HKCU\\Environment",
): Promise<UserPathRead> {
  let stdout: string;
  try {
    const command = `chcp 65001 >nul && reg query ${key}`;
    ({ stdout } = await run("cmd", ["/d", "/s", "/c", command]));
  } catch (err) {
    return { ok: false, detail: `Could not read the user PATH: ${String(err)}` };
  }
  // One line per value, "    Path    REG_EXPAND_SZ    C:\foo;C:\bar", under the key's own line.
  const lines = stdout.split(/\r?\n/);
  const at = lines.findIndex((line) => /^\s+Path\s+REG_/i.test(line));
  if (at === -1 && lines.some((line) => line.startsWith("HKEY_"))) return { ok: true, value: null };
  const value = /^\s+Path\s+REG(?:_EXPAND)?_SZ(?:\s+(.*))?$/i.exec(lines[at] ?? "");
  // A value with a line break in it goes on where the next value, key or blank line belongs.
  const next = lines[at + 1] ?? "";
  if (value === null || !(next === "" || /^\s+\S.*\sREG_/.test(next) || next.startsWith("HKEY_"))) {
    return { ok: false, detail: "Could not read the user PATH from the registry." };
  }
  return { ok: true, value: (value[1] ?? "").trim() };
}
