/**
 * What keeps a Session from working in its folder (workspace-access.ts).
 *
 * - Given a folder that can be read, nothing does.
 * - Given it was deleted, or a file stands in its place, it is missing.
 * - Given this account may not read it, or a folder above it, it is locked: it is still there.
 * - Given it is on a drive that isn't mounted, it is unplugged; given the drive is mounted and the
 *   folder is not on it, it is missing.
 * - Given a link leads to it, or to a folder above it, then the drive of its target counts.
 * - Given another error, then only one that a drive or a share gives is a drive's; one that says
 *   nothing of the folder doesn't stop the conversation.
 * - Resuming a Session whose folder can't be reached is refused, by which of them it is. A folder
 *   that is there and may not be read doesn't stop the conversation.
 */
import { promises } from "node:fs";
import { chmod, mkdir, mkdtemp, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { constants, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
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

it.skipIf(process.platform === "win32")("follows a link to the drive it leads to", async () => {
  const link = join(root, "project");
  await symlink("/Volumes/no-such-drive/project", link);
  expect(await workspaceTrouble(link)).toBe("unplugged");
  expect(await workspaceTrouble(join(link, "packages", "web"))).toBe("unplugged");
  // A link to that link, by a relative path.
  await mkdir(join(root, "work"));
  await symlink("../project/packages", join(root, "work", "packages"));
  expect(await workspaceTrouble(join(root, "work", "packages", "web"))).toBe("unplugged");
  await symlink(join(root, "deleted"), join(root, "stale"));
  expect(await workspaceTrouble(join(root, "stale", "web"))).toBe("missing");
});

it.skipIf(process.platform === "win32")(
  "blames no drive for a path that leads nowhere",
  async () => {
    await symlink(join(root, "loop"), join(root, "loop"));
    expect(await workspaceTrouble(join(root, "loop"))).toBe("missing");
    expect(await workspaceTrouble(join(root, "x".repeat(300)))).toBe("missing");
  },
);

it("takes only a drive's own errors for a drive that is away", async () => {
  const fails = (code: string, errno?: number) =>
    vi.spyOn(promises, "stat").mockRejectedValue(Object.assign(new Error(code), { code, errno }));
  try {
    for (const code of ["EIO", "ENXIO", "ETIMEDOUT", "EHOSTDOWN", "ENOTCONN"]) {
      fails(code);
      expect(await workspaceTrouble(root)).toBe("unplugged");
    }
    const { ESTALE } = constants.errno;
    fails(`Unknown system error -${ESTALE}`, -ESTALE);
    expect(await workspaceTrouble(root)).toBe("unplugged");
    // Too many files open here says nothing of the folder.
    fails("EMFILE");
    expect(await workspaceTrouble(root)).toBeNull();
    await assertWorkspace(root);
  } finally {
    vi.restoreAllMocks();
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
