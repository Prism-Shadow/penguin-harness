import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import * as tar from "tar";
import { afterEach, describe, expect, it } from "vitest";
import {
  installArtifactFromFile,
  sha512Integrity,
} from "@prismshadow/penguin-library-runtime-node/store";
import {
  commitElectronBootloaderPointer,
  resolveElectronBootloaderLaunch,
  runElectronRuntimeBootstrap,
} from "../src/bootstrap.js";

const tmpDirs: string[] = [];

function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-elec-boot-"));
  tmpDirs.push(dir);
  return dir;
}

async function packBootloaderTgz(
  workDir: string,
  opts: {
    version: string;
    electronRange?: string;
    mainCode: string;
    preloadCode?: string;
  },
): Promise<{ tgzPath: string; integrity: string }> {
  const stage = path.join(workDir, `stage-${opts.version}-${Math.random().toString(36).slice(2, 6)}`);
  const pkgDir = path.join(stage, "package");
  fs.mkdirSync(path.join(pkgDir, "dist"), { recursive: true });
  fs.writeFileSync(path.join(pkgDir, "dist", "main.mjs"), opts.mainCode);
  if (opts.preloadCode !== undefined) {
    fs.writeFileSync(path.join(pkgDir, "dist", "preload.cjs"), opts.preloadCode);
  }
  fs.writeFileSync(
    path.join(pkgDir, "package.json"),
    JSON.stringify(
      {
        name: "@penguinharness/bootloader-electron",
        version: opts.version,
        type: "module",
        penguin: {
          kind: "bootloader",
          bootloader: "electron",
          electronRange: opts.electronRange ?? "^43.0.0",
          entry: "dist/main.mjs",
          ...(opts.preloadCode !== undefined ? { preload: "dist/preload.cjs" } : {}),
        },
      },
      null,
      2,
    ),
  );
  const tgzPath = path.join(workDir, `bootloader-${opts.version}.tgz`);
  await tar.create({ gzip: true, cwd: stage, file: tgzPath }, ["package"]);
  return { tgzPath, integrity: sha512Integrity(fs.readFileSync(tgzPath)) };
}

afterEach(async () => {
  while (tmpDirs.length > 0) {
    await fsp.rm(tmpDirs.pop()!, { recursive: true, force: true });
  }
});

describe("library/runtime/electron bootstrap (deterministic, no silent fallback)", () => {
  it("runs the bundled bootloader when no external pointer exists", async () => {
    const root = makeTmpDir();
    let bundledCalled = false;
    const res = await runElectronRuntimeBootstrap({
      dataRoot: root,
      electronVersion: "43.8.3",
      fallbackStart: (ctx) => {
        bundledCalled = true;
        expect(ctx.source).toBe("bundled");
      },
    });
    expect(res).toEqual({ source: "bundled" });
    expect(bundledCalled).toBe(true);
  });

  it("installs via shared store, verifies SHA-512 + electronRange, and dynamically boots upgraded pure-JS bootloader", async () => {
    const work = makeTmpDir();
    const root = path.join(work, "data");
    const markerFile = path.join(work, "booted.json");
    const pkg = await packBootloaderTgz(work, {
      version: "0.2.21",
      electronRange: "^43.0.0",
      preloadCode: "module.exports = 'preload-0.2.21';\n",
      mainCode: `
        import fs from "node:fs";
        export function startElectronBootloader(ctx) {
          fs.writeFileSync(${JSON.stringify(markerFile)}, JSON.stringify({
            version: ctx.bootloaderVersion,
            source: ctx.source,
            hasPreload: typeof ctx.preloadPath === "string" && fs.existsSync(ctx.preloadPath),
          }));
        }
      `,
    });

    const artifact = await installArtifactFromFile({
      root,
      expectedKind: "bootloader",
      tarballPath: pkg.tgzPath,
      expectedIntegrity: pkg.integrity,
      activeElectronVersion: "43.8.3",
    });
    commitElectronBootloaderPointer(root, artifact);

    const outcome = await runElectronRuntimeBootstrap({
      dataRoot: root,
      electronVersion: "43.8.3",
      fallbackStart: () => {
        throw new Error("should not run bundled when external pointer is valid");
      },
    });

    expect(outcome).toEqual({ source: "external", version: "0.2.21" });
    expect(JSON.parse(fs.readFileSync(markerFile, "utf8"))).toEqual({
      version: "0.2.21",
      source: "external",
      hasPreload: true,
    });
  });

  it("fails closed (no silent fallback) on incompatible electronRange or tampered mainEntry", async () => {
    const work = makeTmpDir();
    const root = path.join(work, "data");
    const pkg = await packBootloaderTgz(work, {
      version: "0.2.25",
      electronRange: "^43.0.0",
      mainCode: "export function startElectronBootloader() {}\n",
    });
    const artifact = await installArtifactFromFile({
      root,
      expectedKind: "bootloader",
      tarballPath: pkg.tgzPath,
      expectedIntegrity: pkg.integrity,
      activeElectronVersion: "43.8.3",
    });
    const ptr = commitElectronBootloaderPointer(root, artifact);

    expect(() =>
      resolveElectronBootloaderLaunch({ root, electronVersion: "45.0.0" }),
    ).toThrow(/requires Electron/);

    fs.appendFileSync(ptr.mainEntry, "\n// tampered\n");
    expect(() =>
      resolveElectronBootloaderLaunch({ root, electronVersion: "43.8.3" }),
    ).toThrow(/sha512 verification/);
  });
});
