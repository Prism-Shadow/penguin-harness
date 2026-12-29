/**
 * The image a release ships for other machines (library/machine's shipped-image.ts), with this
 * server's own writer.
 *
 * Scenarios:
 * - Given a release that names what it ships, its version is known with nothing unpacked, and it is
 *   the version the unpacked image has: for a body with names beside it, as the desktop app ships
 *   it, and for a carried store, as npm and the release archives do. Given a body without names,
 *   there is none before it is unpacked.
 * - Given an update, the older release's image goes when the new one is unpacked, in both forms,
 *   and at a start that unpacks none.
 * - Given two needs at the same moment, it is unpacked once.
 * - Given one that was cleaned away, as Settings offers it, the next need unpacks it again.
 * - Given an unpacking that breaks off, what it left is never taken for an image, and the next need
 *   unpacks a whole one.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { buildPointers } from "../../../scripts/deploy-same-build.mjs";
import { writePushedBuild, type PushedBuild } from "../src/hmr/pushed-build.js";
import { ShippedImage } from "../src/machines/shipped-image.js";

const temps: string[] = [];
const temp = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-shipped-image-"));
  temps.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const buildOf = (cli: string): PushedBuild => ({
  platform: "export const platform = 1;\n",
  cli,
  web: { files: { "index.html": Buffer.from("<!doctype html>").toString("base64") } },
});

/** A body as `scripts/deploy.mjs --out` writes it, with its names beside it unless `names` is off. */
function body(cli: string, names = true): string {
  const build = buildOf(cli);
  const file = path.join(temp(), "install-image.gz");
  fs.writeFileSync(file, zlib.gzipSync(Buffer.from(JSON.stringify(build))));
  if (names) {
    const web = Object.fromEntries(
      Object.entries(build.web.files).map(([rel, b64]) => [rel, Buffer.from(b64, "base64")]),
    );
    const at = buildPointers({
      platform: Buffer.from(build.platform),
      cli: Buffer.from(build.cli),
      web,
    });
    fs.writeFileSync(
      file.replace(/\.gz$/, ".json"),
      JSON.stringify({
        platform: { bundle: at.platform },
        cli: { bundle: at.cli },
        web: { manifest: at.web },
      }),
    );
  }
  return file;
}

/** A store as `scripts/pack-carried-store.mjs` writes it. */
async function store(cli: string): Promise<string> {
  const dir = path.join(temp(), "hmr");
  await writePushedBuild(dir, buildOf(cli), new Date("2026-12-25T00:00:00.000Z"));
  return dir;
}

const forms = [
  { form: "a body", ship: async (cli: string) => body(cli) },
  { form: "a carried store", ship: store },
];

const clock = { now: () => new Date("2026-12-25T00:00:00.000Z") };
const imageAt = (dir: string, shipped: string, write?: typeof writePushedBuild) =>
  new ShippedImage(dir, "9.9.9", shipped, clock, write);

describe.each(forms)("an image shipped as $form", ({ ship }) => {
  it("says its version with nothing unpacked, and that is the unpacked one's", async () => {
    const dir = path.join(temp(), "release-image");
    const image = imageAt(dir, await ship("export const cli = 1;\n"));
    const version = image.version();
    expect(version).toMatch(/^9\.9\.9\+hmr\./);
    expect(image.plan()).toBeNull();
    expect(fs.existsSync(dir)).toBe(false);

    await image.ready();
    expect(image.plan()?.version).toBe(version);
    expect(image.version()).toBe(version);
  });

  it("takes the older release's image along when the new one is unpacked", async () => {
    const dir = path.join(temp(), "release-image");
    await imageAt(dir, await ship("export const cli = 1;\n")).ready();
    const older = fs.readdirSync(dir);
    expect(older).toHaveLength(1);

    const image = imageAt(dir, await ship("export const cli = 2;\n"));
    expect((await image.ready()).ok).toBe(true);
    const left = fs.readdirSync(dir);
    expect(left).toHaveLength(1);
    expect(left).not.toEqual(older);
    expect(image.plan()?.version).toBe(image.version());
  });

  it("drops an older release's image at a start that unpacks none, and keeps its own", async () => {
    const dir = path.join(temp(), "release-image");
    const first = imageAt(dir, await ship("export const cli = 1;\n"));
    await first.ready();
    // Left by processes that died; in a container the next one often has the same number.
    fs.mkdirSync(path.join(dir, ".staging-1-0123456789abcdef"));
    fs.mkdirSync(path.join(dir, `.staging-${process.pid}-0123456789abcdef`));
    await first.dropOlder();
    expect(first.plan()).not.toBeNull();
    expect(fs.readdirSync(dir)).toHaveLength(1);

    await imageAt(dir, await ship("export const cli = 2;\n")).dropOlder();
    expect(fs.readdirSync(dir)).toEqual([]);
  });
});

it("has no version to name before it is unpacked when its release names none", async () => {
  const image = imageAt(path.join(temp(), "release-image"), body("export const cli = 1;\n", false));
  expect(image.version()).toBeNull();
  await image.ready();
  expect(image.version()).toMatch(/^9\.9\.9\+hmr\./);
});

it("goes on saying the version that runs when an update replaces the program under it", async () => {
  const file = body("export const cli = 1;\n");
  const image = imageAt(path.join(temp(), "release-image"), file);
  const version = image.version();
  fs.copyFileSync(
    body("export const cli = 2;\n").replace(/\.gz$/, ".json"),
    file.replace(/\.gz$/, ".json"),
  );
  expect(image.version()).toBe(version);
  expect(imageAt(path.join(temp(), "release-image"), file).version()).not.toBe(version);
});

it("is unpacked again for the next need after someone has cleaned it away", async () => {
  const dir = path.join(temp(), "release-image");
  const image = imageAt(dir, body("export const cli = 1;\n"));
  await image.ready();
  const version = image.version();
  fs.rmSync(path.join(dir, fs.readdirSync(dir)[0]!), { recursive: true });
  expect(image.plan()).toBeNull();
  expect(image.version()).toBe(version);

  expect((await image.ready()).ok).toBe(true);
  expect(image.plan()?.version).toBe(version);
});

it("is unpacked once for two needs at the same moment", async () => {
  let writes = 0;
  const image = imageAt(
    path.join(temp(), "release-image"),
    body("export const cli = 1;\n"),
    (...args) => {
      writes += 1;
      return writePushedBuild(...args);
    },
  );
  const [one, two] = await Promise.all([image.ready(), image.ready()]);
  expect(one).toEqual(two);
  expect(one.ok).toBe(true);
  expect(writes).toBe(1);
});

it("never takes what a broken unpacking left for an image, and unpacks a whole one next", async () => {
  const dir = path.join(temp(), "release-image");
  let broken = true;
  const image = imageAt(dir, body("export const cli = 1;\n"), async (hmr, build, at) => {
    const text = await writePushedBuild(hmr, build, at);
    if (!broken) return text;
    fs.rmSync(path.join(hmr, "store", "web"), { recursive: true });
    throw new Error("no space left on device");
  });
  expect(await image.ready()).toEqual({ ok: false, detail: "no space left on device" });
  expect(image.plan()).toBeNull();
  expect(fs.readdirSync(dir)).toEqual([]);

  broken = false;
  expect((await image.ready()).ok).toBe(true);
  expect(image.plan()?.version).toBe(image.version());
});
