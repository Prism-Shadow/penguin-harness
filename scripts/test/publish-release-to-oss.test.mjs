/**
 * Mirroring a release's assets to OSS (scripts/publish-release-to-oss.sh), against an ossutil
 * stand-in that keeps the bucket in a directory:
 * - Given a release that carries the Chrome extension, its version-less zip is mirrored beside
 *   the other assets, byte for byte.
 * - Given a release from before the extension, the rest is mirrored and the run succeeds.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../publish-release-to-oss.sh",
);
const ZIP = "penguin-browser-extension.zip";
const TAG = "v1.2.3";
const BUNDLES = [
  "penguin-linux-x64.tar.gz",
  "penguin-linux-arm64.tar.gz",
  "penguin-darwin-x64.tar.gz",
  "penguin-darwin-arm64.tar.gz",
  "penguin-universal.tar.gz",
  "penguin-win32-x64.zip",
];
const DESKTOP = [
  "penguin-desktop-darwin-arm64.dmg",
  "penguin-desktop-darwin-arm64.zip",
  "penguin-desktop-darwin-x64.dmg",
  "penguin-desktop-darwin-x64.zip",
  "penguin-desktop-linux-x86_64.AppImage",
  "penguin-desktop-linux-amd64.deb",
  "penguin-desktop-win32-x64.exe",
];

/** `cp` in both directions and `api put-object`, over $BUCKET_DIR. */
const OSSUTIL = `#!/bin/sh
local_path() { case "$1" in oss://*) echo "$BUCKET_DIR/\${1#oss://*/}" ;; *) echo "$1" ;; esac; }
if [ "$1" = cp ]; then
  mkdir -p "$(dirname "$(local_path "$3")")"
  exec cp "$(local_path "$2")" "$(local_path "$3")"
fi
while [ $# -gt 0 ]; do
  case "$1" in --key) key="$2" ;; --body) body="\${2#file://}" ;; esac
  shift
done
mkdir -p "$(dirname "$BUCKET_DIR/$key")"
exec cp "$body" "$BUCKET_DIR/$key"
`;

/** Mirrors a release holding `extra` beside the assets every release has; what the bucket got. */
async function mirror(t, extra) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-oss-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const release = path.join(dir, "release");
  const bucket = path.join(dir, "bucket");
  await fs.mkdir(release);
  await fs.writeFile(path.join(dir, "ossutil"), OSSUTIL, { mode: 0o755 });
  const put = (name, body) => fs.writeFile(path.join(release, name), body);
  const sums = async (names) => {
    const lines = [];
    for (const name of names) {
      await put(name, `the bytes of ${name}`);
      const hash = crypto.createHash("sha256").update(`the bytes of ${name}`).digest("hex");
      lines.push(`${hash}  ${name}\n`);
    }
    return lines;
  };
  const bundles = await sums(BUNDLES);
  for (const [i, name] of BUNDLES.entries()) await put(`${name}.sha256`, bundles[i]);
  await put("SHA256SUMS", bundles.join(""));
  await put("SHA256SUMS.desktop", (await sums(DESKTOP)).join(""));
  for (const name of ["install.sh", "install.ps1", ...extra]) await put(name, `it is ${name}`);

  const run = spawnSync("sh", [SCRIPT, release, TAG, "false"], {
    encoding: "utf8",
    env: {
      PATH: process.env.PATH,
      TMPDIR: dir,
      OSSUTIL_BIN: path.join(dir, "ossutil"),
      BUCKET_DIR: bucket,
      OSS_BUCKET: "bucket",
      OSS_REGION: "region",
      OSS_ENDPOINT: "https://oss.example",
      OSS_PUBLIC_BASE_URL: "https://bucket.oss.example",
    },
  });
  assert.equal(run.status, 0, run.stderr);
  const mirrored = path.join(bucket, "releases", TAG);
  return { mirrored, names: await fs.readdir(mirrored) };
}

it("mirrors the Chrome extension's version-less zip with the release", async (t) => {
  const { mirrored, names } = await mirror(t, [ZIP]);
  assert.ok(names.includes("install.sh"));
  assert.equal(await fs.readFile(path.join(mirrored, ZIP), "utf8"), `it is ${ZIP}`);
});

it("mirrors a release that has no Chrome extension", async (t) => {
  const { names } = await mirror(t, []);
  assert.ok(names.includes("install.sh"));
  assert.ok(!names.includes(ZIP));
});
