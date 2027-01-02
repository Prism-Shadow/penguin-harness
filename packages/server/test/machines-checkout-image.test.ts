/**
 * The store a build is laid down as — the server's own writer (hmr/pushed-build.ts) and the
 * meta reader a receiving machine's hmr layer runs, read back whole. The checkout the packer
 * runs in and the packer process itself are the machines domain's own
 * (@prismshadow/penguin-library-machine/checkout-image), tested beside it in
 * library/machine/test/machines-checkout-image.test.ts.
 *
 * Scenarios:
 * - Given a build laid down as a store, the reader that hands builds over gets the same build
 *   back, the hmr layer's own reader finds its CLI, and its helper binaries stay executable.
 * - Given a build with no web entry page, or a path that would leave the store, it is refused
 *   before anything is written.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { readPushedBuild, writePushedBuild } from "../src/hmr/pushed-build.js";
import type { PushedBuild } from "../src/hmr/pushed-build.js";
import { readHarnessMeta } from "../src/harness-meta.js";

const b64 = (text: string) => Buffer.from(text).toString("base64");

const BUILD: PushedBuild = {
  platform: "export const hotPlatform = { id: 'checkout' };\n",
  cli: "export async function cli() { return 0; }\n",
  web: { files: { "index.html": b64("<!doctype html>"), "assets/app.js": b64("console.log(1)") } },
  assets: {
    files: {
      "install.sh": b64("#!/bin/sh\n"),
      "node_modules/node-pty/build/Release/spawn-helper": b64("helper"),
    },
    exec: ["node_modules/node-pty/build/Release/spawn-helper"],
  },
  source: {
    repo: "https://github.com/Prism-Shadow/penguin-harness.git",
    revision: "v0.2.13-1-gabc",
  },
};

const temps: string[] = [];
const temp = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-checkout-image-"));
  temps.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("a build laid down as a store", () => {
  it("comes back whole through the hand-over's reader, and the hmr layer finds its CLI", async () => {
    const root = temp();
    const harness = await writePushedBuild(path.join(root, "hmr"), BUILD, new Date(0));

    const body = readPushedBuild(root);
    if (body === null) throw new Error("the store did not read back");
    const back = JSON.parse(zlib.gunzipSync(body).toString("utf8")) as PushedBuild;
    expect(back.platform).toBe(BUILD.platform);
    expect(back.cli).toBe(BUILD.cli);
    expect(back.web).toEqual(BUILD.web);
    expect(back.source).toEqual(BUILD.source);
    expect(back.assets?.files).toEqual(BUILD.assets?.files);
    // The helper a terminal is spawned through has to arrive runnable.
    expect(back.assets?.exec).toEqual(BUILD.assets?.exec);

    // What `penguin-hmr` runs on the machine that receives this directory.
    const meta = await readHarnessMeta(root);
    expect(meta.kind).toBe("meta");
    if (meta.kind === "meta")
      expect(fs.readFileSync(path.join(root, "hmr", meta.manifest.cli!.bundle!), "utf8")).toBe(
        BUILD.cli,
      );
    expect(JSON.parse(harness)).toMatchObject({
      source: BUILD.source,
      pushedAt: "1970-01-01T00:00:00.000Z",
      cli: { bundle: expect.stringMatching(/^store\/cli\//) },
    });
  });

  it.each([
    ["no web entry page", { ...BUILD, web: { files: { "app.js": b64("x") } } }],
    [
      "a path that leaves the store",
      { ...BUILD, assets: { files: { "../../outside": b64("x") }, exec: [] } },
    ],
  ])("with %s is refused before anything is written", async (_case, build) => {
    const root = temp();
    await expect(writePushedBuild(path.join(root, "hmr"), build, new Date(0))).rejects.toThrow();
    expect(fs.existsSync(path.join(root, "hmr"))).toBe(false);
  });
});
