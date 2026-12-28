/**
 * Staging `@vscode/ripgrep` payloads (`scripts/ripgrep-payload.mjs`) and checking Linux `rg`
 * binaries (`scripts/check-native-glibc.mjs`):
 *
 * - `parseLockfileRipgrepPins` reads `@vscode/ripgrep` and all five release targets from `pnpm-lock.yaml`.
 * - `ripgrepPayload` collects the wrapper, the host's binary, Microsoft's `LICENSE`, and Andrew
 *   Gallant's upstream `LICENSE-RIPGREP-MIT`.
 * - `stageRipgrepTargets` & `deployRipgrepArchiveEntries` unpack from verified tarballs, overwrite
 *   stale pre-existing files on restage, prune siblings, and propagate tampered-tarball errors.
 * - `checkNativeGlibc` validates nested payload tarballs + `archives/ripgrep.tgz` using the exact
 *   `release.yml` `--expect` paths, requires an executable `PT_LOAD` segment, and catches arch
 *   mismatches.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { checkNativeGlibc } from "../check-native-glibc.mjs";
import {
  UPSTREAM_LICENSE_FILENAME,
  deployRipgrepArchiveEntries,
  parseLockfileRipgrepPins,
  ripgrepPayload,
  stageRipgrepTargets,
} from "../ripgrep-payload.mjs";
import { elfObject } from "./elf-fixture.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const tar = createRequire(path.join(ROOT, "packages", "server", "package.json"))("tar");

async function makeTgz(dir, entries, topDir = "package") {
  const base = path.join(dir, `src-${Math.random().toString(36).slice(2)}`);
  const src = topDir ? path.join(base, topDir) : base;
  for (const [rel, content] of Object.entries(entries)) {
    const file = path.join(src, ...rel.split("/"));
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(file, content);
  }
  const out = path.join(dir, `archive-${Math.random().toString(36).slice(2)}.tgz`);
  await tar.c(
    { gzip: true, cwd: base, file: out },
    topDir ? [topDir] : [...new Set(Object.keys(entries).map((k) => k.split("/")[0]))],
  );
  const bytes = await fsp.readFile(out);
  const integrity = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
  return { file: out, bytes, integrity };
}

it("parses @vscode/ripgrep and all five release targets from the real pnpm-lock.yaml", async () => {
  const lockfile = await fsp.readFile(path.join(ROOT, "pnpm-lock.yaml"), "utf8");
  const pins = parseLockfileRipgrepPins(lockfile);
  assert.match(pins.version, /^\d+\.\d+\.\d+$/);
  assert.match(pins.wrapperIntegrity, /^sha512-/);
  for (const target of ["linux-x64", "linux-arm64", "darwin-x64", "darwin-arm64", "win32-x64"]) {
    assert.match(pins.targets.get(target) ?? "", /^sha512-/, `missing pin for ${target}`);
  }
});

it("collects the host's installed ripgrep payload with both LICENSE files and executable flag", () => {
  const entries = ripgrepPayload(path.join(ROOT, "packages", "core"));
  const rels = entries.map((e) => e.rel);
  assert.ok(rels.includes("@vscode/ripgrep/package.json"));
  assert.ok(rels.includes("@vscode/ripgrep/LICENSE"));
  assert.ok(rels.includes(`@vscode/ripgrep/${UPSTREAM_LICENSE_FILENAME}`));
  const hostPrefix = `@vscode/ripgrep-${process.platform}-${process.arch}/`;
  assert.ok(rels.includes(`${hostPrefix}LICENSE`));
  assert.ok(rels.includes(`${hostPrefix}${UPSTREAM_LICENSE_FILENAME}`));
  const binRel = `${hostPrefix}${process.platform === "win32" ? "bin/rg.exe" : "bin/rg"}`;
  const binEntry = entries.find((e) => e.rel === binRel);
  assert.ok(binEntry?.exec === true);
});

it("stages verified targets, overwrites stale bytes on restage, and propagates deploy verification errors", async () => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-rg-payload-test-"));
  try {
    const wrapper = await makeTgz(tmp, {
      "package.json": '{"name":"@vscode/ripgrep","version":"9.9.9"}',
      LICENSE: "MIT Microsoft",
      "lib/index.js": "export const rgPath = '';",
    });
    const linuxArm = await makeTgz(tmp, {
      "package.json": '{"name":"@vscode/ripgrep-linux-arm64","version":"9.9.9"}',
      LICENSE: "MIT Microsoft",
      "bin/rg": "#!/bin/sh\necho verified-arm64-v9\n",
    });
    const lockfilePath = path.join(tmp, "pnpm-lock.yaml");
    await fsp.writeFile(
      lockfilePath,
      [
        "packages:",
        `  '@vscode/ripgrep-linux-x64@9.9.9':`,
        `    resolution: {integrity: ${linuxArm.integrity}}`,
        `  '@vscode/ripgrep-linux-arm64@9.9.9':`,
        `    resolution: {integrity: ${linuxArm.integrity}}`,
        `  '@vscode/ripgrep-darwin-x64@9.9.9':`,
        `    resolution: {integrity: ${linuxArm.integrity}}`,
        `  '@vscode/ripgrep-darwin-arm64@9.9.9':`,
        `    resolution: {integrity: ${linuxArm.integrity}}`,
        `  '@vscode/ripgrep-win32-x64@9.9.9':`,
        `    resolution: {integrity: ${linuxArm.integrity}}`,
        `  '@vscode/ripgrep@9.9.9':`,
        `    resolution: {integrity: ${wrapper.integrity}}`,
        "",
      ].join("\n"),
    );

    const nodeModules = path.join(tmp, "out", "node_modules");
    const staleSibling = path.join(nodeModules, "@vscode", "ripgrep-darwin-x64");
    await fsp.mkdir(staleSibling, { recursive: true });
    await fsp.writeFile(path.join(staleSibling, "package.json"), "{}");

    const existingTarget = path.join(nodeModules, "@vscode", "ripgrep-linux-arm64");
    await fsp.mkdir(path.join(existingTarget, "bin"), { recursive: true });
    await fsp.writeFile(path.join(existingTarget, "package.json"), '{"version":"1.0.0"}');
    await fsp.writeFile(path.join(existingTarget, "LICENSE"), "OLD");
    await fsp.writeFile(path.join(existingTarget, "bin", "rg"), "STALE-BINARY");

    await stageRipgrepTargets(nodeModules, ["linux-arm64"], {
      lockfilePath,
      cacheDir: path.join(tmp, "cache"),
      fetchImpl: async (url) => {
        if (String(url).includes("ripgrep-9.9.9.tgz")) {
          return new Response(wrapper.bytes, { status: 200 });
        }
        if (String(url).includes("ripgrep-linux-arm64-9.9.9.tgz")) {
          return new Response(linuxArm.bytes, { status: 200 });
        }
        return new Response("not found", { status: 404 });
      },
    });

    assert.equal(fs.existsSync(staleSibling), false, "unrequested target directory was pruned");
    const stagedBin = path.join(existingTarget, "bin", "rg");
    assert.equal(await fsp.readFile(stagedBin, "utf8"), "#!/bin/sh\necho verified-arm64-v9\n");
    const upstreamLic = await fsp.readFile(
      path.join(existingTarget, UPSTREAM_LICENSE_FILENAME),
      "utf8",
    );
    assert.match(upstreamLic, /Copyright \(c\) 2015 Andrew Gallant/);

    // `deployRipgrepArchiveEntries` must propagate tampered tarball errors instead of falling back.
    const fakeRepo = path.join(tmp, "fake-repo");
    await fsp.mkdir(fakeRepo, { recursive: true });
    await fsp.copyFile(lockfilePath, path.join(fakeRepo, "pnpm-lock.yaml"));
    await assert.rejects(
      () =>
        deployRipgrepArchiveEntries({
          root: fakeRepo,
          cacheDir: path.join(tmp, "cache-bad"),
          offlineLocalOnly: false,
          fetchImpl: async () => new Response(Buffer.from("corrupted"), { status: 200 }),
        }),
      /integrity is sha512-/,
    );
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true });
  }
});

it("checkNativeGlibc validates nested release archives (`penguin/lib/...` & `archives/ripgrep.tgz`) and rejects non-executable ELFs", async () => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-rg-elf-test-"));
  try {
    const x64Exe = elfObject({ machine: "x64", needs: {}, executable: true });
    const arm64Exe = elfObject({ machine: "arm64", needs: {}, executable: true });

    const innerRgArchive = await makeTgz(
      tmp,
      {
        "node_modules/@vscode/ripgrep-linux-x64/bin/rg": x64Exe,
        "node_modules/@vscode/ripgrep-linux-arm64/bin/rg": arm64Exe,
      },
      "",
    );
    const outerPayload = await makeTgz(
      tmp,
      {
        "lib/node_modules/@vscode/ripgrep-linux-x64/bin/rg": x64Exe,
        "lib/hmr/store/assets/a1/archives/ripgrep.tgz": innerRgArchive.bytes,
      },
      "penguin",
    );
    const payloadTarGz = path.join(tmp, "linux-x64.tar.gz");
    await fsp.copyFile(outerPayload.file, payloadTarGz);

    const ok = await checkNativeGlibc([payloadTarGz], {
      expect: [
        "penguin/lib/node_modules/@vscode/ripgrep-linux-x64/bin/rg",
        "archives/ripgrep.tgz!node_modules/@vscode/ripgrep-linux-x64/bin/rg",
        "archives/ripgrep.tgz!node_modules/@vscode/ripgrep-linux-arm64/bin/rg",
      ],
    });
    assert.deepEqual(ok.problems, []);
    assert.equal(ok.checked.length, 3);

    // A shared-object ELF without an executable PT_LOAD segment (`executable: false`) is rejected.
    const nonExecDir = path.join(
      tmp,
      "non-exec",
      "node_modules",
      "@vscode",
      "ripgrep-linux-x64",
      "bin",
    );
    await fsp.mkdir(nonExecDir, { recursive: true });
    await fsp.writeFile(
      path.join(nonExecDir, "rg"),
      elfObject({ machine: "x64", needs: {}, executable: false }),
    );
    const noLoad = await checkNativeGlibc([path.join(tmp, "non-exec")]);
    assert.equal(noLoad.problems.length, 1);
    assert.match(noLoad.problems[0], /no executable PT_LOAD segment/);

    const wrongArchDir = path.join(
      tmp,
      "wrong",
      "node_modules",
      "@vscode",
      "ripgrep-linux-arm64",
      "bin",
    );
    await fsp.mkdir(wrongArchDir, { recursive: true });
    await fsp.writeFile(path.join(wrongArchDir, "rg"), x64Exe);
    const bad = await checkNativeGlibc([path.join(tmp, "wrong")]);
    assert.equal(bad.problems.length, 1);
    assert.match(bad.problems[0], /sits under linux-arm64 but is built for x64/);
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true });
  }
});
