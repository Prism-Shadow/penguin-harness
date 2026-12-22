/**
 * The upgrade body streamed to a file (hmr/pushed-build.ts writePushedBuildFile) — the copy
 * the harness history keeps of every booted version — against the in-memory reader a
 * hand-over sends.
 *
 * Scenarios:
 * - Given a store with a bundle and an asset larger than one read piece, the streamed file
 *   holds exactly the body the in-memory reader returns.
 * - Given no store, or a damaged web archive, nothing is written and the writer says so.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import * as tar from "tar";
import { afterEach, describe, expect, it } from "vitest";
import {
  CarriedStoreInvalidError,
  layCarriedStore,
  readCarriedStore,
} from "@prismshadow/penguin-library-bootstrap/carried-store";
import { packHmrState, sameBuild } from "@prismshadow/penguin-library-machine/install-server";
import { ShippedImage } from "@prismshadow/penguin-library-machine/shipped-image";
import { unpackedAssetsDir } from "../src/hmr/asset-archives.js";
import {
  readPushedBuild,
  writePushedBuild,
  writePushedBuildFile,
} from "../src/hmr/pushed-build.js";
import type { PushedBuild } from "../src/hmr/pushed-build.js";

const b64 = (bytes: string | Buffer) => Buffer.from(bytes).toString("base64");

const BUILD: PushedBuild = {
  // Longer than one read piece, with characters that need escaping and ones outside the BMP
  // across the cuts: the pieces have to join up into the one string literal.
  platform: `export const platform = "quotes \\" and \\n newlines ${"\u{1F600}\t".repeat(300_000)}";\n`,
  cli: "export async function cli() { return 0; }\n",
  web: { files: { "index.html": b64("<!doctype html>"), "assets/app.js": b64("console.log(1)") } },
  assets: {
    files: {
      "install.sh": b64("#!/bin/sh\n"),
      // Not a multiple of 3 bytes and several read chunks long: the base64 has to join up.
      "native/big.bin": b64(crypto.randomBytes(3 * 64 * 1024 * 2 + 7)),
      "node_modules/node-pty/build/Release/spawn-helper": b64("helper"),
    },
    exec: ["node_modules/node-pty/build/Release/spawn-helper"],
  },
  source: { repo: "https://example.invalid/repo.git", revision: "v1" },
};

const temps: string[] = [];
const temp = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-pushed-build-stream-"));
  temps.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("the upgrade body streamed to a file", () => {
  it("is exactly the body the in-memory reader returns", async () => {
    const root = temp();
    await writePushedBuild(path.join(root, "hmr"), BUILD, new Date(0));
    const file = path.join(root, "out", "build.gz");

    expect(await writePushedBuildFile(root, file)).toBe(true);

    const inMemory = readPushedBuild(root);
    if (inMemory === null) throw new Error("the store did not read back");
    const streamed = zlib.gunzipSync(fs.readFileSync(file)).toString("utf8");
    expect(streamed).toBe(zlib.gunzipSync(inMemory).toString("utf8"));
    const back = JSON.parse(streamed) as PushedBuild;
    expect(back.assets?.files).toEqual(BUILD.assets?.files);
    expect(back.assets?.exec).toEqual(BUILD.assets?.exec);
  });

  it("writes nothing when nothing was pushed here", async () => {
    const root = temp();
    const file = path.join(root, "out", "build.gz");
    expect(await writePushedBuildFile(root, file)).toBe(false);
    expect(fs.existsSync(file)).toBe(false);
  });

  it("leaves no file behind when the web archive is damaged", async () => {
    const root = temp();
    const harness = JSON.parse(
      await writePushedBuild(path.join(root, "hmr"), BUILD, new Date(0)),
    ) as { web: { manifest: string } };
    fs.writeFileSync(path.join(root, "hmr", harness.web.manifest), "not gzip");
    const file = path.join(root, "out", "build.gz");

    expect(await writePushedBuildFile(root, file)).toBe(false);
    expect(fs.existsSync(file)).toBe(false);
  });

  it("carries selected app and scoped app-plugins across A -> B -> C, isolates failed reinstall, and refuses pre-M5 stripped images", async () => {
    const root = temp();
    const installA = path.join(root, "install-a");
    const carriedDir = path.join(installA, "lib", "dist", "hmr");
    const appPluginsDir = path.join(
      installA,
      "lib",
      "node_modules",
      "@prismshadow",
      "penguin-server",
      "dist",
      "app-plugins",
    );
    const seedSrc = path.join(root, "plugins-src");
    fs.mkdirSync(path.join(seedSrc, "plugins"), { recursive: true });
    fs.writeFileSync(path.join(seedSrc, "plugins", "package.json"), "{}");
    const pluginsTgzPath = path.join(root, "plugins.tgz");
    tar.createSync(
      { gzip: true, file: pluginsTgzPath, cwd: seedSrc, portable: true, mtime: new Date(0) },
      ["plugins/package.json"],
    );
    const carriedBuild: PushedBuild = {
      platform: 'export const app = "selected-alt-app";\n',
      cli: "export async function cli() { return 0; }\n",
      web: { files: { "index.html": b64("<!doctype html><div>alt-app</div>") } },
      assets: { files: { "archives/plugins.tgz": b64(fs.readFileSync(pluginsTgzPath)) } },
      source: { repo: "https://example.invalid/repo.git", revision: "v1" },
    };
    const settingRel = [
      "plugins",
      "app-plugins",
      "@prismshadow",
      "penguin-library-setting",
      "dist",
      "index.js",
    ] as const;
    const writeInstallA = async (settingVersion: string): Promise<void> => {
      fs.rmSync(installA, { recursive: true, force: true });
      await writePushedBuild(carriedDir, carriedBuild, new Date(0));
      fs.writeFileSync(
        path.join(installA, "lib", ".install-identity.json"),
        JSON.stringify({ runtime: "sha512-local", host: "sha512-local", main: "@prismshadow/app" }),
      );
      const settingDist = path.join(
        appPluginsDir,
        "@prismshadow",
        "penguin-library-setting",
        "dist",
      );
      fs.mkdirSync(settingDist, { recursive: true });
      fs.writeFileSync(
        path.join(appPluginsDir, "package.json"),
        JSON.stringify({
          dependencies: { "@prismshadow/penguin-library-setting": settingVersion },
        }),
      );
      fs.writeFileSync(
        path.join(appPluginsDir, "@prismshadow", "penguin-library-setting", "package.json"),
        JSON.stringify({ name: "@prismshadow/penguin-library-setting", version: settingVersion }),
      );
      fs.writeFileSync(
        path.join(settingDist, "index.js"),
        `export const settingVersion = ${JSON.stringify(settingVersion)};\n`,
      );
    };

    await writeInstallA("2.0.0");
    const homeA = path.join(root, "home-a");
    const drySrc = await layCarriedStore(carriedDir, path.join(homeA, "hmr"), { dryRun: true });
    const src1 = await layCarriedStore(carriedDir, path.join(homeA, "hmr"), {
      activation: "act-a-1",
    });
    expect(src1.image).toBe(drySrc.image);
    const shippedReady = await new ShippedImage(
      path.join(homeA, "machines", "release-image"),
      "0.2.23",
      carriedDir,
    ).ready();
    expect(shippedReady.ok).toBe(true);
    if (!shippedReady.ok) throw new Error(shippedReady.detail);
    expect(shippedReady.plan.hmrDir).toBe(
      path.join(homeA, "machines", "release-image", src1.image, "hmr"),
    );

    // A -> B remote install (delete A install dir before B unpack to prove zero A-path coupling).
    const harnessA1 = fs.readFileSync(path.join(homeA, "hmr", "harness.json"), "utf8");
    const packedAB = await packHmrState(path.join(homeA, "hmr"), harnessA1, "harness.json.next");
    fs.rmSync(installA, { recursive: true, force: true });

    const homeB = path.join(root, "home-b");
    const hmrB = path.join(homeB, "hmr");
    fs.mkdirSync(hmrB, { recursive: true });
    const abTar = path.join(root, "ab.tgz");
    fs.writeFileSync(abTar, packedAB);
    tar.extractSync({ file: abTar, cwd: hmrB });
    fs.renameSync(path.join(hmrB, "harness.json.next"), path.join(hmrB, "harness.json"));

    const harnessB = fs.readFileSync(path.join(hmrB, "harness.json"), "utf8");
    const parsedB = JSON.parse(harnessB) as {
      assets: { dir: string };
      installActivation?: unknown;
    };
    expect(sameBuild(harnessB, harnessA1)).toBe(true);
    expect(parsedB.installActivation).toBeUndefined();
    const unpackedB = unpackedAssetsDir(path.join(hmrB, parsedB.assets.dir));
    expect(fs.readFileSync(path.join(unpackedB, ...settingRel), "utf8")).toBe(
      'export const settingVersion = "2.0.0";\n',
    );

    // B -> C hot relay: streamed equals in-memory and carries selected app + scoped Setting plugin.
    const bcFile = path.join(root, "bc.gz");
    expect(await writePushedBuildFile(homeB, bcFile)).toBe(true);
    const bodyBC = zlib.gunzipSync(readPushedBuild(homeB)!).toString("utf8");
    expect(zlib.gunzipSync(fs.readFileSync(bcFile)).toString("utf8")).toBe(bodyBC);
    const parsedBC = JSON.parse(bodyBC) as PushedBuild & {
      resident?: unknown;
      installActivation?: unknown;
    };
    expect(parsedBC.resident).toBeUndefined();
    expect(parsedBC.installActivation).toBeUndefined();
    expect(parsedBC.platform).toContain("selected-alt-app");

    const homeC = path.join(root, "home-c");
    const parsedC = JSON.parse(
      await writePushedBuild(path.join(homeC, "hmr"), parsedBC, new Date(0)),
    ) as { assets: { dir: string } };
    const unpackedC = unpackedAssetsDir(path.join(homeC, "hmr", parsedC.assets.dir));
    expect(fs.readFileSync(path.join(unpackedC, ...settingRel), "utf8")).toBe(
      'export const settingVersion = "2.0.0";\n',
    );

    // Changed Setting with same host changes image id; failed next generation keeps active state intact.
    await writeInstallA("3.0.0");
    const src2 = await readCarriedStore(carriedDir);
    expect(src2.source.image).not.toBe(src1.image);
    await layCarriedStore(carriedDir, path.join(homeA, "hmr"), { activation: "act-a-2" });
    const harnessA2 = fs.readFileSync(path.join(homeA, "hmr", "harness.json"), "utf8");
    expect(sameBuild(harnessB, harnessA2)).toBe(false);

    await writeInstallA("4.0.0");
    const src3 = await readCarriedStore(carriedDir);
    const carriedManifest = JSON.parse(
      fs.readFileSync(path.join(carriedDir, "harness.json"), "utf8"),
    ) as { web: { manifest: string } };
    fs.writeFileSync(path.join(carriedDir, carriedManifest.web.manifest), "not-gzip");
    await expect(
      layCarriedStore(carriedDir, path.join(homeA, "hmr"), { activation: "act-a-3" }),
    ).rejects.toThrow(CarriedStoreInvalidError);
    expect(fs.readFileSync(path.join(homeA, "hmr", "harness.json"), "utf8")).toBe(harnessA2);
    expect(fs.existsSync(path.join(homeA, "hmr", "store", "carried", src3.source.image))).toBe(
      false,
    );

    // Pre-M5 stripped warm Home (archive assets without app-plugins): refuse export without mutating Home.
    const warmHome = path.join(root, "warm-pre-m5");
    const warmHmr = path.join(warmHome, "hmr");
    const warmBase = JSON.parse(
      await writePushedBuild(warmHmr, carriedBuild, new Date(0)),
    ) as Record<string, unknown>;
    const warmHarness = JSON.stringify(
      {
        ...warmBase,
        source: {
          repo: "https://example.invalid/repo.git",
          revision: "v1",
          channel: "shipped-image",
          image: "0123456789abcdef",
        },
      },
      null,
      2,
    );
    fs.writeFileSync(path.join(warmHmr, "harness.json"), warmHarness);
    const strippedFile = path.join(root, "stripped.gz");
    expect(readPushedBuild(warmHome)).toBeNull();
    expect(await writePushedBuildFile(warmHome, strippedFile)).toBe(false);
    expect(fs.existsSync(strippedFile)).toBe(false);
    await expect(packHmrState(warmHmr)).rejects.toThrow(/app-plugins/);
    expect(fs.readFileSync(path.join(warmHmr, "harness.json"), "utf8")).toBe(warmHarness);

    // Local generation active alongside other archives/*.tgz: export MUST pack actual B into
    // archives/app-plugins.tgz so receiver unpackedAssetsDir() extracts B rather than falling back to A.
    const genId = "0123456789abcdef0123456789abcdef";
    const genApDir = path.join(homeA, "hmr", "store", "generations", genId, "app-plugins");
    const genSettingDir = path.join(genApDir, "@prismshadow", "penguin-library-setting", "dist");
    fs.mkdirSync(genSettingDir, { recursive: true });
    fs.writeFileSync(
      path.join(genApDir, "package.json"),
      JSON.stringify({
        name: "penguin-app-plugins",
        private: true,
        dependencies: { "@prismshadow/penguin-library-setting": "9.9.9" },
      }),
    );
    fs.writeFileSync(
      path.join(genApDir, "@prismshadow", "penguin-library-setting", "package.json"),
      JSON.stringify({ name: "@prismshadow/penguin-library-setting", version: "9.9.9" }),
    );
    fs.writeFileSync(
      path.join(genSettingDir, "index.js"),
      'export const settingVersion = "9.9.9";\n',
    );
    const genDir = path.join(homeA, "hmr", "store", "generations", genId);
    fs.writeFileSync(
      path.join(genDir, "generation.json"),
      JSON.stringify({ schemaVersion: 1, id: genId }),
    );
    const curManifestA = JSON.parse(
      fs.readFileSync(path.join(homeA, "hmr", "harness.json"), "utf8"),
    ) as Record<string, unknown>;
    fs.writeFileSync(
      path.join(homeA, "hmr", "harness.json"),
      JSON.stringify(
        {
          ...curManifestA,
          appPlugins: { dir: `store/generations/${genId}/app-plugins` },
          generation: genId,
        },
        null,
        2,
      ),
    );
    const exportedGenBuf = readPushedBuild(homeA);
    expect(exportedGenBuf).not.toBeNull();
    const exportedGenStreamFile = path.join(root, "exported-gen.gz");
    expect(await writePushedBuildFile(homeA, exportedGenStreamFile)).toBe(true);
    const exportedGenParsed = JSON.parse(
      zlib.gunzipSync(fs.readFileSync(exportedGenStreamFile)).toString("utf8"),
    ) as PushedBuild;
    expect(exportedGenParsed.assets?.files["archives/app-plugins.tgz"]).toBeDefined();
    expect(exportedGenParsed.assets?.files["archives/plugins.tgz"]).toBeDefined();
    expect(
      Object.keys(exportedGenParsed.assets?.files ?? {}).some((k) =>
        k.startsWith("plugins/app-plugins/"),
      ),
    ).toBe(false);
    const homeGenRecv = path.join(root, "home-gen-recv");
    const parsedGenRecv = JSON.parse(
      await writePushedBuild(path.join(homeGenRecv, "hmr"), exportedGenParsed, new Date(0)),
    ) as { assets: { dir: string } };
    const unpackedGenRecv = unpackedAssetsDir(
      path.join(homeGenRecv, "hmr", parsedGenRecv.assets.dir),
    );
    expect(fs.readFileSync(path.join(unpackedGenRecv, ...settingRel), "utf8")).toBe(
      'export const settingVersion = "9.9.9";\n',
    );

    // packHmrState must preserve BOTH generation.json AND app-plugins/ so replicas carry the complete generation.
    const packedGenState = await packHmrState(path.join(homeA, "hmr"));
    const replicaHmr = path.join(root, "replica-hmr");
    fs.mkdirSync(replicaHmr, { recursive: true });
    const packedFile = path.join(root, "replica-state.tgz");
    fs.writeFileSync(packedFile, packedGenState);
    await tar.x({ cwd: replicaHmr, file: packedFile });
    expect(
      fs.existsSync(path.join(replicaHmr, "store", "generations", genId, "generation.json")),
    ).toBe(true);
    expect(
      fs.readFileSync(
        path.join(
          replicaHmr,
          "store",
          "generations",
          genId,
          "app-plugins",
          "@prismshadow",
          "penguin-library-setting",
          "dist",
          "index.js",
        ),
        "utf8",
      ),
    ).toBe('export const settingVersion = "9.9.9";\n');
  });
});
