import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";

/** Writes a file only the current user can read or write. */
export function writeOwnerOnlyFile(file: string, content: string | Buffer): void {
  // Never reuse an existing temp file: its inherited or explicit ACL could survive the write.
  fs.rmSync(file, { force: true });
  fs.writeFileSync(file, content, { mode: 0o600 });
  restrictOwnerOnly(file);
  assertOwnerOnly(file);
}

/** Re-applies the owner-only restriction to an existing file. */
export function restrictOwnerOnly(file: string): void {
  if (process.platform === "win32") {
    const user = os.userInfo().username;
    execFileSync(
      "icacls",
      [
        file,
        "/inheritance:r",
        "/grant:r",
        `${user}:F`,
        "/remove:g",
        "*S-1-1-0",
        "*S-1-5-32-545",
        "*S-1-5-11",
        "*S-1-5-18",
        "*S-1-5-32-544",
      ],
      { stdio: "ignore", windowsHide: true },
    );
    return;
  }
  fs.chmodSync(file, 0o600);
}

/** Fails closed when an existing secret file is readable beyond the current user. */
export function assertOwnerOnly(file: string): void {
  if (process.platform === "win32") {
    const user = os.userInfo().username;
    const output = execFileSync("icacls", [file], { encoding: "utf8", windowsHide: true });
    const aceLines = output.split(/\r?\n/).filter((line) => /:\([A-Z,]+\)/.test(line));
    if (aceLines.length === 0 || aceLines.some((line) => !line.includes(user))) {
      throw new Error(`${file} grants access beyond the current user.`);
    }
    return;
  }
  const mode = fs.statSync(file).mode & 0o777;
  if ((mode & 0o077) !== 0) {
    throw new Error(
      `${file} must not be accessible by group or others (mode ${mode.toString(8)}).`,
    );
  }
}
