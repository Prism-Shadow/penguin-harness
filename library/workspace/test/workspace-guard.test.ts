/**
 * Unit tests for Workspace validation: only requires an existing directory;
 * location is not constrained to the Project directory (reachability is
 * governed by file permissions).
 */
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { assertWorkspaceAllowed } from "../src/workspace-guard.js";

let symlinkCapability: boolean | undefined;

/**
 * Whether this process can create symbolic links at all. Windows denies symlink creation
 * without a privilege or Developer Mode (EPERM), so tests that need a real symlink skip when
 * the probe fails — and still run wherever the capability exists (Linux/macOS, elevated or
 * Developer-Mode Windows) instead of vanishing on every Windows machine. The probe tries once
 * in a temp directory and caches the answer.
 */
function canCreateSymlink(): boolean {
  if (symlinkCapability === undefined) {
    const probeDir = mkdtempSync(path.join(os.tmpdir(), "penguin-symlink-probe-"));
    try {
      // A directory link, the variant the guarded cases create; the privilege gate is the
      // same for file links.
      symlinkSync(probeDir, path.join(probeDir, "probe"), "dir");
      symlinkCapability = true;
    } catch {
      symlinkCapability = false;
    } finally {
      // maxRetries for the same ci-windows cascade reason createTestApp's cleanup documents.
      rmSync(probeDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  }
  return symlinkCapability;
}

/** A fresh directory under the OS temp directory; the test removes it when done. */
async function makeTempRoot(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), "penguin-server-test-"));
}

// Symlink creation needs a privilege or Developer Mode on Windows; canCreateSymlink()
// probes once and caches, so these cases still run where the capability exists.
const itWithSymlinks = it.skipIf(!canCreateSymlink());

describe("workspace-guard", () => {
  let root: string;
  let projectA: string;

  beforeEach(async () => {
    root = await makeTempRoot();
    projectA = path.join(root, "project-aaaa0001");
    await fs.mkdir(path.join(projectA, "workdir"), { recursive: true });
  });
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  const guard = (workspace: string) => assertWorkspaceAllowed({ workspace });

  it("an existing directory is allowed and its realpath returned", async () => {
    const ws = await guard(path.join(projectA, "workdir"));
    expect(ws).toBe(await fs.realpath(path.join(projectA, "workdir")));
  });

  it("any directory outside the Project directory is likewise allowed", async () => {
    const outside = path.join(root, "elsewhere");
    await fs.mkdir(outside, { recursive: true });
    await expect(guard(outside)).resolves.toBe(await fs.realpath(outside));
  });

  itWithSymlinks("symlinks resolve to their realpath before returning", async () => {
    const outside = path.join(root, "linked");
    await fs.mkdir(outside, { recursive: true });
    const link = path.join(projectA, "escape");
    await fs.symlink(outside, link, "dir");
    await expect(guard(link)).resolves.toBe(await fs.realpath(outside));
  });

  it("a nonexistent path → 400 workspace_not_found", async () => {
    const err = await guard(path.join(projectA, "ghost")).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect((err as HttpError).status).toBe(400);
    expect((err as HttpError).code).toBe("workspace_not_found");
  });

  it("a file (not a directory) → 400 workspace_not_found", async () => {
    const file = path.join(projectA, "a-file.txt");
    await fs.writeFile(file, "x", "utf8");
    const err = await guard(file).catch((e: unknown) => e);
    expect((err as HttpError).status).toBe(400);
    expect((err as HttpError).code).toBe("workspace_not_found");
  });
});
