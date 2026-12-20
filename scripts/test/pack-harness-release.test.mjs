/** Offline behavior tests for immutable release `manifest.tsv` composition. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { composeManifest, packHarnessRelease } from "../pack-harness-release.mjs";

const sri = (seed) => `sha512-${createHash("sha512").update(seed).digest("base64")}`;
const SETTING = "@prismshadow/penguin-library-setting";
const RSI = "@penguinharness/rsi-workbench";
const PACKAGES = [
  { role: "plugin", name: RSI, version: "0.2.1" },
  { role: "library", name: SETTING, version: "0.2.23" },
  { role: "web", name: "@prismshadow/penguin-web", version: "0.2.23" },
  { role: "host", name: "@prismshadow/penguin-server", version: "0.2.23" },
  { role: "runtime", name: "@prismshadow/penguin-runtime-node-linux-x64", version: "24.14.1" },
];
const INDEX = [
  ...PACKAGES.map(({ name, version }) => ({ name, version, integrity: sri(`${name}@${version}`) })),
  { name: SETTING, version: "0.2.24", integrity: sri(`${SETTING}@0.2.24`) },
];
const RELEASE = { version: "0.2.23", packages: PACKAGES };
const swap = (name, patch) => ({
  ...RELEASE,
  packages: PACKAGES.map((p) => (p.name === name ? { ...p, ...patch } : p)),
});

it("preserves exact indexed SRI and isolates library version bumps", () => {
  const toLines = (r) => composeManifest(r, INDEX).trimEnd().split("\n");
  const lines = toLines(RELEASE);
  assert.equal(lines[0], "penguin-harness\t1\t0.2.23\tlinux-x64");
  assert.deepEqual(
    lines.slice(1).map((l) => l.split("\t")[0]),
    ["runtime", "host", "web", "library", "plugin"],
  );
  assert.equal(lines[5], `plugin\t${RSI}\t0.2.1\t${sri(`${RSI}@0.2.1`)}`);
  const bumped = toLines(swap(SETTING, { version: "0.2.24" }));
  assert.equal(bumped.length, lines.length);
  assert.deepEqual(
    lines.filter((line, i) => line !== bumped[i]),
    [`library\t${SETTING}\t0.2.23\t${sri(`${SETTING}@0.2.23`)}`],
  );
});

it("disambiguates multi-digest pins and publishes immutable manifest.tsv", () => {
  const alt = sri("rsi-alt");
  const multi = [...INDEX, { name: RSI, version: "0.2.1", integrity: alt }];
  assert.throws(() => composeManifest(RELEASE, multi), /ambiguous/);
  assert.ok(composeManifest(swap(RSI, { integrity: alt }), multi).includes(`\t${alt}\n`));

  const yanked = [...INDEX, { name: RSI, version: "0.2.1", integrity: alt, yanked: true }];
  assert.throws(() => composeManifest(swap(RSI, { integrity: alt }), yanked), /yanked/);
  const dupHost = [...PACKAGES, { role: "host", name: "other-host", version: "1.0.0" }];
  assert.throws(() => composeManifest({ ...RELEASE, packages: dupHost }, INDEX), /duplicate host/);

  const work = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-manifest-"));
  try {
    const [releasePath, indexPath, outDir] = ["release.json", "index.json", "out"].map((f) =>
      path.join(work, f),
    );
    const publish = () => packHarnessRelease({ releasePath, indexPath, outDir });
    fs.writeFileSync(releasePath, JSON.stringify(RELEASE));
    fs.writeFileSync(indexPath, JSON.stringify(INDEX));
    const manifestPath = publish();
    assert.deepEqual(fs.readdirSync(outDir), ["manifest.tsv"]);
    const first = fs.readFileSync(manifestPath, "utf8");
    assert.equal(publish(), manifestPath);
    fs.writeFileSync(releasePath, JSON.stringify(swap(SETTING, { version: "0.2.24" })));
    assert.throws(publish, /conflicting/);
    assert.equal(fs.readFileSync(manifestPath, "utf8"), first);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});
