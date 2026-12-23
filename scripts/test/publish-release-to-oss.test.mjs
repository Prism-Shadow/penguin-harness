/**
 * The mirror's pointers, moved by the real script against a bucket that is a folder and a `gh`
 * that answers from a list of releases:
 * - a release that is GitHub's latest moves latest.json and leaves rc.json alone;
 * - a candidate moves rc.json and leaves latest.json alone, byte for byte;
 * - a re-run of an older candidate moves nothing: rc.10 is newer than rc.9, and publishing order
 *   does not decide it;
 * - asked not to move a pointer, it mirrors the assets only.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, it } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../publish-release-to-oss.sh", import.meta.url));
const roots = [];
after(() => roots.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

const BUNDLES = [
  ...["linux-x64", "linux-arm64", "darwin-x64", "darwin-arm64", "universal"].map(
    (target) => `penguin-${target}.tar.gz`,
  ),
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

/** A bucket, a release's assets, and the two commands the script calls, on PATH. */
function fixture(releases) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-oss-"));
  roots.push(root);
  const bucket = path.join(root, "bucket");
  const bin = path.join(root, "bin");
  fs.mkdirSync(bucket);
  fs.mkdirSync(bin);
  const command = (name, body) =>
    fs.writeFileSync(path.join(bin, name), `#!/usr/bin/env node\n${body}`, { mode: 0o755 });
  command(
    "ossutil",
    `const fs = require("node:fs"), path = require("node:path");
const args = process.argv.slice(2), bucket = ${JSON.stringify(bucket)};
const at = (uri) => uri.startsWith("oss://bucket/") ? path.join(bucket, uri.slice(13)) : uri;
const value = (flag) => args[args.indexOf(flag) + 1];
const [from, to] = args[0] === "cp"
  ? [at(args[1]), at(args[2])]
  : [value("--body").slice(7), path.join(bucket, value("--key"))];
if (!fs.existsSync(from) || (args[0] === "api" && fs.existsSync(to))) process.exit(1);
fs.mkdirSync(path.dirname(to), { recursive: true });
fs.copyFileSync(from, to);`,
  );
  command(
    "gh",
    `const releases = ${JSON.stringify(releases)};
console.log(process.argv[3] === "list"
  ? JSON.stringify(releases)
  : releases.find((r) => !r.isPrerelease && !r.isDraft).tagName);`,
  );
  const mirror = (tag, update = "true") => {
    const assets = path.join(root, `assets-${tag}`);
    fs.rmSync(assets, { recursive: true, force: true });
    fs.mkdirSync(assets);
    const write = (name, text) => fs.writeFileSync(path.join(assets, name), text);
    const sum = (name) =>
      `${createHash("sha256")
        .update(fs.readFileSync(path.join(assets, name)))
        .digest("hex")}  ${name}\n`;
    for (const name of [...BUNDLES, ...DESKTOP, "install.sh", "install.ps1"]) {
      write(name, `${tag} ${name}`);
    }
    for (const name of BUNDLES) write(`${name}.sha256`, sum(name));
    write("SHA256SUMS", BUNDLES.map(sum).join(""));
    write("SHA256SUMS.desktop", DESKTOP.map(sum).join(""));
    const run = spawnSync("sh", [script, assets, tag, update], {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        OSS_BUCKET: "bucket",
        OSS_REGION: "region",
        OSS_ENDPOINT: "oss.example",
        OSS_PUBLIC_BASE_URL: "https://mirror.example/",
        GH_TOKEN: "unused",
        GITHUB_REPOSITORY: "example/repo",
      },
    });
    assert.equal(run.status, 0, run.stdout + run.stderr);
  };
  const read = (name) => {
    const file = path.join(bucket, name);
    return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
  };
  return { mirror, read };
}

const release = (tagName, isPrerelease = false) => ({ tagName, isPrerelease, isDraft: false });

it("a candidate moves rc.json and leaves the pointer releases follow as it was", () => {
  const { mirror, read } = fixture([release("v0.3.0-rc.1", true), release("v0.2.24")]);
  mirror("v0.2.24");
  const before = read("latest.json");
  assert.equal(JSON.parse(before).tag, "v0.2.24");
  assert.equal(read("rc.json"), null);

  mirror("v0.3.0-rc.1");

  assert.equal(read("latest.json"), before);
  assert.deepEqual(JSON.parse(read("rc.json")), {
    schemaVersion: 1,
    tag: "v0.3.0-rc.1",
    version: "0.3.0-rc.1",
    releaseBaseUrl: "https://mirror.example/releases/v0.3.0-rc.1",
  });
  assert.equal(read("releases/v0.3.0-rc.1/install.sh"), "v0.3.0-rc.1 install.sh");
});

it("a late re-run of an older candidate never moves rc.json back", () => {
  const { mirror, read } = fixture([
    release("v0.3.0-rc.9", true),
    release("plugins/2026-12", true),
    release("v0.3.0-rc.10", true),
    release("v0.2.24"),
  ]);
  mirror("v0.3.0-rc.10");
  mirror("v0.3.0-rc.9");

  assert.equal(JSON.parse(read("rc.json")).tag, "v0.3.0-rc.10");
  assert.notEqual(read("releases/v0.3.0-rc.9/install.sh"), null);
});

it("moves no pointer when it is not asked to", () => {
  const { mirror, read } = fixture([release("v0.2.24")]);
  mirror("v0.2.23", "false");

  assert.equal(read("latest.json"), null);
  assert.notEqual(read("releases/v0.2.23/install.sh"), null);
});
