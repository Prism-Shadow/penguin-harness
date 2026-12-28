/**
 * The upgrade body streamed to a file (hmr/pushed-build.ts writePushedBuildFile) — the copy
 * the harness history keeps of every booted version — against the in-memory reader a
 * hand-over sends.
 *
 * Scenarios:
 * - Given a store with a bundle and an asset larger than one read piece, the streamed file
 *   holds exactly the body the in-memory reader returns.
 * - The unpacked runtime is omitted, but nested project files with that name survive.
 * - Given no store, or a damaged or missing web archive, nothing is left on disk.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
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

  it("skips only the runtime copy of the unpacked assets", async () => {
    const root = temp();
    const files = { "native/.unpacked/item": b64("keep"), "archives/a": b64("archive") };
    const manifest = JSON.parse(
      await writePushedBuild(path.join(root, "hmr"), { ...BUILD, assets: { files } }, new Date(0)),
    ) as { assets: { dir: string } };
    const cache = path.join(root, "hmr", manifest.assets.dir, ".unpacked", "native");
    fs.mkdirSync(cache, { recursive: true });
    fs.writeFileSync(path.join(cache, "local"), "omit");
    const file = path.join(root, "out", "build.gz");
    expect(await writePushedBuildFile(root, file)).toBe(true);
    for (const body of [fs.readFileSync(file), readPushedBuild(root)!]) {
      expect(JSON.parse(zlib.gunzipSync(body).toString()).assets.files).toEqual(files);
    }
  });

  it("discards a partial snapshot when the web archive is missing", async () => {
    const root = temp();
    const manifest = JSON.parse(
      await writePushedBuild(path.join(root, "hmr"), BUILD, new Date(0)),
    ) as { web: { manifest: string } };
    fs.unlinkSync(path.join(root, "hmr", manifest.web.manifest));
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
});
