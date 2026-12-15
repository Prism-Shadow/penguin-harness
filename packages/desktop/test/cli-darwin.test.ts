import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attemptDarwinLink } from "../src/cli-darwin.js";

/**
 * The macOS install against real directories: a link directory the user cannot create stands
 * in for /usr/local/bin on a Mac without Homebrew. POSIX permissions are the point, so the
 * suite skips on Windows, and as root, where nothing is refused.
 */
const refusable = process.platform !== "win32" && process.getuid?.() !== 0;
const describePosix = describe.skipIf(!refusable);

let tmp: string;
let appPath: string;
let lockedParent: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-cli-darwin-"));
  appPath = path.join(tmp, "PenguinHarness.app", "Contents", "Resources", "app");
  fs.mkdirSync(path.join(appPath, "bin"), { recursive: true });
  fs.writeFileSync(path.join(appPath, "bin", "penguin"), "#!/bin/sh\n");
  lockedParent = path.join(tmp, "usr-local");
  fs.mkdirSync(lockedParent);
  fs.chmodSync(lockedParent, 0o555);
});

afterEach(() => {
  fs.chmodSync(lockedParent, 0o755);
  fs.rmSync(tmp, { recursive: true, force: true });
});

describePosix("the macOS penguin install", () => {
  it("never prompts at launch: a refused write records that it needs permission", async () => {
    const escalate = vi.fn(async () => undefined);
    const link = path.join(lockedParent, "bin", "penguin");
    const outcome = await attemptDarwinLink({
      appPath,
      link,
      force: false,
      elevate: false,
      escalate,
    });
    expect(outcome).toMatchObject({ ok: false, result: "needs-permission" });
    expect(outcome.declined).toBeUndefined();
    expect(escalate).not.toHaveBeenCalled();
    expect(fs.existsSync(link)).toBe(false);
  });

  it("prompts only when the person asked, with the link and the bundle's launcher", async () => {
    const escalate = vi.fn(async () => undefined);
    const link = path.join(lockedParent, "bin", "penguin");
    const outcome = await attemptDarwinLink({
      appPath,
      link,
      force: false,
      elevate: true,
      escalate,
    });
    expect(outcome).toMatchObject({ ok: true, result: "installed" });
    expect(escalate).toHaveBeenCalledWith(path.join(appPath, "bin", "penguin"), link);
  });

  it("records a cancelled prompt as the person's decline", async () => {
    const escalate = vi.fn(async () => {
      throw new Error("User canceled.");
    });
    const link = path.join(lockedParent, "bin", "penguin");
    const outcome = await attemptDarwinLink({
      appPath,
      link,
      force: false,
      elevate: true,
      escalate,
    });
    expect(outcome).toMatchObject({ ok: false, result: "failed", declined: true });
  });

  it("links without any prompt where the directory is the user's own", async () => {
    const escalate = vi.fn(async () => undefined);
    const link = path.join(tmp, "homebrew-bin", "penguin");
    const first = await attemptDarwinLink({
      appPath,
      link,
      force: false,
      elevate: false,
      escalate,
    });
    expect(first).toMatchObject({ ok: true, result: "installed" });
    expect(fs.readlinkSync(link)).toBe(path.join(appPath, "bin", "penguin"));
    // An existing install keeps working: the next launch finds it current and writes nothing.
    const again = await attemptDarwinLink({
      appPath,
      link,
      force: false,
      elevate: false,
      escalate,
    });
    expect(again).toMatchObject({ ok: true, result: "current" });
    expect(escalate).not.toHaveBeenCalled();
  });
});
