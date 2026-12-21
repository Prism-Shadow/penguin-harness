/** Offline behavior tests for immutable release `manifest.json` composition. */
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
const WEB = "@prismshadow/penguin-web";
const SERVER = "@prismshadow/penguin-server";
const HMR = "@prismshadow/penguin-hmr";
const PACKAGES = [
  { role: "plugin", name: RSI, version: "0.2.1" },
  { role: "library", name: SETTING, version: "0.2.23" },
  { role: "web", name: WEB, version: "0.2.23" },
  { role: "host", name: SERVER, version: "0.2.23" },
  { role: "runtime", name: "@prismshadow/penguin-runtime-node-linux-x64", version: "24.14.1" },
];
const INDEX = [
  ...PACKAGES.map(({ name, version }) => ({ name, version, integrity: sri(`${name}@${version}`) })),
  { name: SETTING, version: "0.2.24", integrity: sri(`${SETTING}@0.2.24`) },
];
const RELEASE = { version: "0.2.23", main: RSI, packages: PACKAGES };
const swap = (name, patch) => ({
  ...RELEASE,
  packages: PACKAGES.map((p) => (p.name === name ? { ...p, ...patch } : p)),
});

it("composes deterministic JSON with distinct main, exact SRI, and local Setting bump", () => {
  const text = composeManifest(RELEASE, INDEX);
  const reordered = {
    packages: [...PACKAGES].reverse().map(({ version, name, role }) => ({ version, name, role })),
    main: RSI,
    version: "0.2.23",
  };
  assert.equal(composeManifest(reordered, [...INDEX].reverse()), text);
  const doc = JSON.parse(text);
  assert.ok(text.endsWith("\n") && !text.includes("\r"));
  const { packages, ...header } = doc;
  assert.deepEqual(header, { schemaVersion: 1, version: "0.2.23", target: "linux-x64", main: RSI });
  assert.deepEqual(
    packages.map((p) => p.role),
    ["runtime", "host", "web", "library", "plugin"],
  );
  assert.equal(packages[4].integrity, sri(`${RSI}@0.2.1`));

  const bumped = JSON.parse(composeManifest(swap(SETTING, { version: "0.2.24" }), INDEX));
  assert.deepEqual(
    packages.filter((p, i) => JSON.stringify(p) !== JSON.stringify(bumped.packages[i])),
    [{ role: "library", name: SETTING, version: "0.2.23", integrity: sri(`${SETTING}@0.2.23`) }],
  );
});

it("rejects invalid main or digests and publishes immutable manifest.json", () => {
  const alt = sri("rsi-alt");
  const multi = [...INDEX, { name: RSI, version: "0.2.1", integrity: alt }];
  assert.throws(() => composeManifest({ version: "0.2.23", packages: PACKAGES }, INDEX), /main/);
  assert.throws(() => composeManifest({ ...RELEASE, main: "./dist/index.js" }, INDEX), /main/);
  assert.throws(() => composeManifest({ ...RELEASE, main: "@penguinharness/none" }, INDEX), /main/);
  assert.throws(() => composeManifest({ ...RELEASE, main: WEB }, INDEX), /disallowed role web/);
  const hmrPkgs = [...PACKAGES, { role: "plugin", name: HMR, version: "0.2.23" }];
  const hmrIdx = [...INDEX, { name: HMR, version: "0.2.23", integrity: sri(`${HMR}@0.2.23`) }];
  assert.throws(() => composeManifest({ ...RELEASE, main: HMR, packages: hmrPkgs }, hmrIdx), /HMR/);
  const ok = JSON.parse(composeManifest({ ...RELEASE, main: SERVER, packages: hmrPkgs }, hmrIdx));
  assert.ok(ok.main === SERVER && ok.packages.some((p) => p.name === HMR));
  assert.throws(() => composeManifest(RELEASE, multi), /ambiguous/);
  const pinned = JSON.parse(composeManifest(swap(RSI, { integrity: alt }), multi));
  assert.equal(pinned.packages[4].integrity, alt);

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
    assert.deepEqual(fs.readdirSync(outDir), ["manifest.json"]);
    const first = fs.readFileSync(manifestPath, "utf8");
    assert.equal(publish(), manifestPath);
    fs.writeFileSync(releasePath, JSON.stringify(swap(SETTING, { version: "0.2.24" })));
    assert.throws(publish, /conflicting/);
    assert.equal(fs.readFileSync(manifestPath, "utf8"), first);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});
