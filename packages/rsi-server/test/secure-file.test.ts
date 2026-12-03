/**
 * Owner-only secret files:
 * - Given a written secret file, the current user can read it and no group/other access remains.
 * - Given a file with inherited, group-readable, or explicitly wide permissions, assertOwnerOnly
 *   fails closed.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { assertOwnerOnly, writeOwnerOnlyFile } from "../src/service/secure-file.js";

describe("owner-only secret files", () => {
  const dirs: string[] = [];

  afterEach(async () => {
    while (dirs.length > 0) await rm(dirs.pop()!, { recursive: true, force: true });
  });

  async function tempFile(name: string): Promise<string> {
    const dir = await mkdtemp(path.join(os.tmpdir(), "rsi-secure-"));
    dirs.push(dir);
    return path.join(dir, name);
  }

  it("writes a file the current user alone can read", async () => {
    const file = await tempFile("secret");
    writeOwnerOnlyFile(file, "secret\n");
    expect(() => assertOwnerOnly(file)).not.toThrow();
    if (process.platform === "win32") {
      const output = execFileSync("icacls", [file], { encoding: "utf8", windowsHide: true });
      expect(output).not.toContain("(I)");
      return;
    }
    expect(fs.statSync(file).mode & 0o077).toBe(0);
  });

  it("rejects inherited or explicitly wide permissions", async () => {
    const file = await tempFile("exposed");
    if (process.platform === "win32") {
      fs.writeFileSync(file, "secret\n");
      expect(() => assertOwnerOnly(file)).toThrow(/beyond the current user/);

      execFileSync("icacls", [file, "/grant:r", "*S-1-1-0:(F)"], {
        stdio: "ignore",
        windowsHide: true,
      });
      expect(() => assertOwnerOnly(file)).toThrow(/beyond the current user/);
      return;
    }

    writeOwnerOnlyFile(file, "secret\n");
    fs.chmodSync(file, 0o644);
    expect(() => assertOwnerOnly(file)).toThrow(/group or others/);
  });
});
