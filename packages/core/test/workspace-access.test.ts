/**
 * What keeps a Session from working in its folder (workspace-access.ts).
 *
 * - Given a folder that can be read, nothing does.
 * - Given it was deleted, or a file stands in its place, it is missing.
 * - Given this account may not read it, or a folder above it, it is locked: it is still there.
 * - Given it is on a drive that isn't mounted, it is unplugged; given the drive is mounted and the
 *   folder is not on it, it is missing.
 * - Resuming a Session whose folder can't be reached is refused, by which of them it is. A folder
 *   that is there and may not be read doesn't stop the conversation.
 */
import { chmod, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { WorkspaceMissingError, assertWorkspace, workspaceTrouble } from "../src/index.js";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "penguin-workspace-access-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

it("tells a folder that can be used from one that is missing", async () => {
  expect(await workspaceTrouble(root)).toBeNull();
  expect(await workspaceTrouble(join(root, "deleted"))).toBe("missing");
  const file = join(root, "file");
  await writeFile(file, "");
  expect(await workspaceTrouble(file)).toBe("missing");
  expect(await workspaceTrouble(join(file, "below"))).toBe("missing");
});

it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
  "says that a folder may not be read, not that it is missing",
  async () => {
    const folder = join(root, "private");
    await mkdir(join(folder, "work"), { recursive: true });
    await chmod(folder, 0o000);
    try {
      expect(await workspaceTrouble(folder)).toBe("locked");
      expect(await workspaceTrouble(join(folder, "work"))).toBe("locked");
      await assertWorkspace(folder);
      await expect(assertWorkspace(join(folder, "work"))).rejects.toMatchObject({
        trouble: "locked",
      });
    } finally {
      await chmod(folder, 0o700);
    }
  },
);

it.skipIf(process.platform === "win32")("knows a drive that isn't connected", async () => {
  for (const drive of ["/Volumes/no-such-drive", "/media/someone/no-such-drive"]) {
    expect(await workspaceTrouble(drive)).toBe("unplugged");
    expect(await workspaceTrouble(`${drive}/work/site`)).toBe("unplugged");
  }
});

it.runIf(process.platform === "darwin")("looks for the folder on a drive that is", async () => {
  const [mounted] = await readdir("/Volumes");
  expect(await workspaceTrouble(`/Volumes/${mounted}/no-such-folder`)).toBe("missing");
});

it("is refused by which of them it is", () => {
  const refused = new WorkspaceMissingError("/work/site", "locked");
  expect(refused.trouble).toBe("locked");
  expect(refused.message).toContain("/work/site");
  expect(refused.message).not.toContain("no longer exists");
});
