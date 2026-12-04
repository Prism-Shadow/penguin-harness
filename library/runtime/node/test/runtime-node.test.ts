import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import * as tar from "tar";
import { afterEach, describe, expect, it } from "vitest";
import { consumeParkPointer, writeParkPointer } from "../src/handoff.js";
import {
  activeRuntimeEnvPath,
  parseActiveRuntimeEnv,
  readActiveRuntimePointer,
  writeActiveRuntimePointer,
} from "../src/pointer.js";
import {
  resolveActiveRuntime,
  resolveEmbeddedRuntime,
  resolveSystemRuntime,
  selectManagedVersion,
} from "../src/providers.js";
import {
  UpgradeStoreError,
  commitActivePointer,
  installArtifactFromFile,
  pruneInactiveManagedRuntimes,
  sha512Integrity,
} from "../src/store.js";

const tmpDirs: string[] = [];

function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-p12-rt-node-"));
  tmpDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tmpDirs.length > 0) {
    await fsp.rm(tmpDirs.pop()!, { recursive: true, force: true });
  }
});

describe("PRFC-0012 library/runtime/node", () => {
  it("packs pure-binary runtime, writes JSON+.env active pointer, and prunes inactive managed dirs", async () => {
    const work = makeTmpDir();
    const root = path.join(work, "root");
    const makeRuntimeTgz = async (version: string) => {
      const stage = path.join(work, `stage-${version}`);
      const pkgDir = path.join(stage, "package");
      const entry = process.platform === "win32" ? "bin/node.exe" : "bin/node";
      fs.mkdirSync(path.join(pkgDir, "bin"), { recursive: true });
      fs.writeFileSync(path.join(pkgDir, ...entry.split("/")), "#!/bin/sh\necho ok\n", { mode: 0o755 });
      fs.writeFileSync(
        path.join(pkgDir, "package.json"),
        JSON.stringify({
          name: "@penguinharness/runtime-node",
          version,
          penguin: { kind: "runtime", runtime: "node", os: process.platform, arch: process.arch, entry },
        }),
      );
      const blobPath = path.join(work, `rt-${version}.tgz`);
      await tar.create({ gzip: true, cwd: stage, file: blobPath }, ["package"]);
      return { blobPath, integrity: sha512Integrity(fs.readFileSync(blobPath)) };
    };

    const v1 = await makeRuntimeTgz("24.12.0");
    const v2 = await makeRuntimeTgz("24.12.1");

    const inst1 = await installArtifactFromFile({
      root,
      expectedKind: "runtime",
      tarballPath: v1.blobPath,
      expectedIntegrity: v1.integrity,
    });
    commitActivePointer(root, inst1);

    const inst2 = await installArtifactFromFile({
      root,
      expectedKind: "runtime",
      tarballPath: v2.blobPath,
      expectedIntegrity: v2.integrity,
    });
    commitActivePointer(root, inst2);

    // Active runtime pointer is published in both JSON and flat shell-readable .env
    const ptrRead = readActiveRuntimePointer(root);
    expect(ptrRead.kind).toBe("ok");
    if (ptrRead.kind === "ok") {
      expect(ptrRead.pointer.provider).toBe("managed");
      expect(ptrRead.pointer.version).toBe("24.12.1");
    }
    const envParsed = parseActiveRuntimeEnv(fs.readFileSync(activeRuntimeEnvPath(root), "utf8"));
    expect(envParsed.PENGUIN_ACTIVE_RUNTIME_PROVIDER).toBe("managed");
    expect(envParsed.PENGUIN_ACTIVE_RUNTIME_VERSION).toBe("24.12.1");
    expect(envParsed.PENGUIN_ACTIVE_RUNTIME_BIN).toBe(inst2.entryPath);

    // PRFC-0012 §7: active-only runtime dir prunes obsolete v1 immediately
    const removed = await pruneInactiveManagedRuntimes(root, "node", inst2.dir);
    expect(removed).toContain(path.resolve(inst1.dir));
    expect(fs.existsSync(inst1.dir)).toBe(false);
    expect(fs.existsSync(inst2.dir)).toBe(true);
  });

  it("supports system (zero-write non-interference), embedded, and managed pinned-range providers", () => {
    const work = makeTmpDir();
    const root = path.join(work, "root");
    const sys = resolveSystemRuntime({
      binaryPath: process.execPath,
      compatRange: ">=20.0.0",
      probeVersion: () => "v24.12.0",
    });
    expect(sys.provider).toBe("system");
    expect(fs.existsSync(path.join(root, "runtimes"))).toBe(false);

    expect(() =>
      resolveSystemRuntime({
        binaryPath: process.execPath,
        compatRange: ">=99.0.0",
        probeVersion: () => "v24.12.0",
      }),
    ).toThrow(UpgradeStoreError);

    const emb = resolveEmbeddedRuntime({
      binaryPath: "/app/PenguinHarness",
      version: "24.12.0",
      compatRange: ">=24.0.0 <25.0.0",
    });
    expect(emb.provider).toBe("embedded");

    expect(
      selectManagedVersion({
        availableVersions: ["24.1.0", "24.1.5", "24.2.0"],
        recommendedVersion: "24.2.0",
        pinnedRange: "24.1.x",
        compatRange: ">=24.0.0 <25.0.0",
      }),
    ).toBe("24.1.5");

    writeActiveRuntimePointer(root, {
      provider: "system",
      runtime: "node",
      version: "24.12.0",
      binaryPath: process.execPath,
    });
    expect(resolveActiveRuntime({ root, compatRange: ">=24.0.0" })?.provider).toBe("system");
  });

  it("writes pointer-only 0600 park.json with replacedRuntimeDir and deletes on consumption", () => {
    const root = makeTmpDir();
    const parkPath = writeParkPointer(root, {
      generation: 2,
      host: "127.0.0.1",
      port: 54321,
      root,
      fromPid: 12345,
      runtimeVersion: "24.12.0",
      hmrLayerVersion: "0.2.20",
      replacedRuntimeDir: path.join(root, "runtimes", "node", "24.11.0"),
    });
    const ptr = consumeParkPointer(parkPath);
    expect(ptr.replacedRuntimeDir).toContain("24.11.0");
    expect(fs.existsSync(parkPath)).toBe(false);

    expect(sha512Integrity(Buffer.from("ok"))).toMatch(/^sha512-/);
  });
});
