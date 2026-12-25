/**
 * Windows NSIS program file inventory collected during electron-builder's afterPack hook:
 * - Includes `resources\elevate.exe` for NSIS builds even though electron-builder v26 injects it
 *   into the archive after afterPack runs.
 * - Avoids duplicating `resources\elevate.exe` when it already exists in `appOutDir`.
 * - Omits `resources\elevate.exe` for non-NSIS targets or when `packElevateHelper` is disabled
 *   for per-user installers, while still including it when `perMachine` forces the helper.
 */
import fsp from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { collectWindowsProgramFiles } = require("../build/windows-program-inventory.cjs") as {
  collectWindowsProgramFiles: (context: {
    appOutDir: string;
    packager?: {
      info?: { framework?: { isCopyElevateHelper?: boolean } };
      config?: { nsis?: { packElevateHelper?: boolean; perMachine?: boolean } };
    };
    targets?: Array<{
      name?: string;
      options?: { packElevateHelper?: boolean; perMachine?: boolean };
    }>;
  }) => Promise<string[]>;
};

const dirs: string[] = [];

async function makeAppDir(extraFiles: string[] = []): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-inventory-"));
  dirs.push(dir);
  await fsp.mkdir(path.join(dir, "resources"), { recursive: true });
  await fsp.writeFile(path.join(dir, "PenguinHarness.exe"), "exe");
  await fsp.writeFile(path.join(dir, "resources", "app-update.yml"), "provider: github\n");
  for (const rel of extraFiles) {
    const full = path.join(dir, rel);
    await fsp.mkdir(path.dirname(full), { recursive: true });
    await fsp.writeFile(full, "fixture");
  }
  return dir;
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => fsp.rm(dir, { recursive: true, force: true })));
});

describe("Windows program file inventory", () => {
  it("adds resources\\elevate.exe for NSIS targets when absent from appOutDir", async () => {
    const appOutDir = await makeAppDir();
    const files = await collectWindowsProgramFiles({
      appOutDir,
      targets: [{ name: "nsis", options: {} }],
    });
    expect(files).toEqual([
      "PenguinHarness.exe",
      "resources\\app-update.yml",
      "resources\\elevate.exe",
    ]);
  });

  it("does not duplicate resources\\elevate.exe if already unpacked in appOutDir", async () => {
    const appOutDir = await makeAppDir(["resources/Elevate.exe"]);
    const files = await collectWindowsProgramFiles({
      appOutDir,
      targets: [{ name: "nsis", options: {} }],
    });
    expect(files).toEqual([
      "PenguinHarness.exe",
      "resources\\Elevate.exe",
      "resources\\app-update.yml",
    ]);
  });

  it("omits resources\\elevate.exe for dir-only targets", async () => {
    const appOutDir = await makeAppDir();
    const files = await collectWindowsProgramFiles({
      appOutDir,
      targets: [{ name: "dir" }],
    });
    expect(files).toEqual(["PenguinHarness.exe", "resources\\app-update.yml"]);
  });

  it("respects packElevateHelper=false unless perMachine forces elevation", async () => {
    const appOutDir = await makeAppDir();
    const perUser = await collectWindowsProgramFiles({
      appOutDir,
      targets: [{ name: "nsis", options: { packElevateHelper: false } }],
    });
    expect(perUser).toEqual(["PenguinHarness.exe", "resources\\app-update.yml"]);

    const perMachine = await collectWindowsProgramFiles({
      appOutDir,
      targets: [{ name: "nsis", options: { packElevateHelper: false, perMachine: true } }],
    });
    expect(perMachine).toEqual([
      "PenguinHarness.exe",
      "resources\\app-update.yml",
      "resources\\elevate.exe",
    ]);
  });
});
