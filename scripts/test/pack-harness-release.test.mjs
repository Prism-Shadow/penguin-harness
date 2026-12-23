/** Offline behavior tests for immutable release `manifest.json` composition. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import {
  appPluginsContainerManifest,
  libraryPluginPackages,
  stageAppPlugins,
} from "../lib/app-plugins.mjs";
import { composeManifest, packHarnessRelease } from "../pack-harness-release.mjs";

const sri = (seed) => `sha512-${createHash("sha512").update(seed).digest("base64")}`;
const SETTING = "@prismshadow/penguin-library-setting";
const RSI = "@penguinharness/rsi-workbench";
const WEB = "@prismshadow/penguin-web";
const SERVER = "@prismshadow/penguin-server";
const HMR = "@prismshadow/penguin-hmr";
const RT = "@prismshadow/penguin-runtime-node-";
const PACKAGES = [
  { role: "plugin", name: RSI, version: "0.2.1" },
  { role: "library", name: SETTING, version: "0.2.23" },
  { role: "web", name: WEB, version: "0.2.23" },
  { role: "host", name: SERVER, version: "0.2.23" },
  { role: "runtime", name: `${RT}linux-x64`, version: "24.14.1" },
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

it("requires exact semver and preserves build metadata on releases and package pins", () => {
  const indexWith = (version) => [...INDEX, { name: SETTING, version, integrity: sri(version) }];
  const version = "0.2.24-rc.1+build.007";
  const release = { ...swap(SETTING, { version }), version };
  const doc = JSON.parse(composeManifest(release, indexWith(version)));
  assert.equal(doc.version, version);
  assert.equal(doc.packages.find((p) => p.name === SETTING).version, version);

  const tooLong = "1.2.3+".padEnd(257, "a");
  for (const bad of ["v1.2.3", "1.2.3+build ", "9007199254740992.0.0", tooLong]) {
    const pin = swap(SETTING, { version: bad });
    assert.throws(() => composeManifest({ ...RELEASE, version: bad }, INDEX), /exact semver/);
    assert.throws(() => composeManifest(pin, indexWith(bad)), /invalid semver/);
  }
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

it("packs unmodified npm library tarballs via stock npm pack --json with verifiable sha512 integrity", () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-lib-pack-test-"));
  try {
    const dir = path.join(work, "alpha");
    fs.mkdirSync(path.join(dir, "dist"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify(
        {
          name: "@prismshadow/penguin-library-alpha",
          version: "0.2.23",
          type: "module",
          main: "./dist/index.js",
          exports: { ".": { import: "./dist/index.js" } },
          dependencies: { hono: "^4.0.0" },
        },
        null,
        2,
      ),
    );
    fs.writeFileSync(path.join(dir, "dist", "index.js"), "export default { modules: [] };\n");
    fs.writeFileSync(path.join(dir, "ifaces.json"), '{"ifaces":{},"types":{},"modules":{}}\n');
    const outDir = path.join(work, "tarballs");
    fs.mkdirSync(outDir, { recursive: true });
    const res = spawnSync("npm", ["pack", "--json", "--pack-destination", outDir], {
      cwd: dir,
      encoding: "utf8",
    });
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const [meta] = JSON.parse(res.stdout);
    assert.equal(meta.name, "@prismshadow/penguin-library-alpha");
    assert.equal(meta.version, "0.2.23");
    const tgz = fs.readFileSync(path.join(outDir, meta.filename));
    assert.equal(`sha512-${createHash("sha512").update(tgz).digest("base64")}`, meta.integrity);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});

it("stages body-free app-plugins container manifest while wiping prior bodies", async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-app-plugins-container-test-"));
  try {
    const mkLib = (slug) => {
      const name = `@prismshadow/penguin-library-${slug}`;
      const dir = path.join(work, "libs", slug);
      fs.mkdirSync(path.join(dir, "dist"), { recursive: true });
      fs.writeFileSync(
        path.join(dir, "package.json"),
        `${JSON.stringify({ name, version: "0.2.23", type: "module", main: "./dist/index.js", exports: { ".": { import: "./dist/index.js" } }, files: ["dist", "ifaces.json"] }, null, 2)}\n`,
      );
      fs.writeFileSync(path.join(dir, "dist", "index.js"), `export default { slug: "${slug}" };\n`);
      fs.writeFileSync(path.join(dir, "ifaces.json"), JSON.stringify({ ifaces: {}, modules: {} }));
      return {
        name,
        version: "0.2.23",
        dir,
        entry: "dist/index.js",
        files: ["dist", "ifaces.json"],
      };
    };
    const libs = [mkLib("setting"), mkLib("db")];
    const dest = path.join(work, "dist", "app-plugins");

    await stageAppPlugins(dest, libs);
    assert.ok(
      fs.existsSync(path.join(dest, "@prismshadow", "penguin-library-setting", "dist", "index.js")),
    );

    await stageAppPlugins(dest, libs, { bodies: false });
    assert.deepEqual(fs.readdirSync(dest), ["package.json"]);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dest, "package.json"), "utf8")), {
      private: true,
      dependencies: {
        "@prismshadow/penguin-library-db": "0.2.23",
        "@prismshadow/penguin-library-setting": "0.2.23",
      },
    });
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});

it("composes matched concrete targets and rejects target/runtime/host mismatches", () => {
  const HOST = "@prismshadow/penguin-host-";
  const row = (name, v = "24.14.1") => ({ name, version: v, integrity: sri(`${name}@${v}`) });
  const withRt = (rt, target, host = SERVER) => ({
    ...(target === undefined ? RELEASE : { ...RELEASE, target }),
    packages: PACKAGES.map((p) => ({ ...p, name: { runtime: rt, host }[p.role] ?? p.name })),
  });
  for (const target of ["linux-x64", "linux-arm64", "darwin-x64", "darwin-arm64", "win32-x64"]) {
    const name = `${RT}${target}`;
    const idx = target === "linux-x64" ? INDEX : [...INDEX, row(name)];
    const explicit = composeManifest(withRt(name, target), idx);
    assert.equal(composeManifest(withRt(name), idx), explicit);
    const doc = JSON.parse(explicit);
    assert.equal(doc.target, target);
    assert.equal(doc.packages[0].name, name);
  }
  const darwinRt = `${RT}darwin-arm64`;
  const extraIdx = [
    ...INDEX,
    row(`${RT}universal`),
    row("@evil/penguin-runtime-node-linux-x64"),
    row(darwinRt),
    row(`${HOST}linux-x64`, "0.2.23"),
    row(`${HOST}darwin-arm64`, "0.2.23"),
  ];
  const qualified = JSON.parse(
    composeManifest(withRt(darwinRt, undefined, `${HOST}darwin-arm64`), extraIdx),
  );
  assert.equal(qualified.target, "darwin-arm64");
  assert.equal(qualified.packages[1].name, `${HOST}darwin-arm64`);
  for (const target of ["darwin-arm64", undefined]) {
    assert.throws(
      () => composeManifest(withRt(darwinRt, target, `${HOST}linux-x64`), extraIdx),
      /host .* does not match target darwin-arm64/,
    );
  }
  assert.throws(() => composeManifest({ ...RELEASE, target: "darwin-arm64" }, INDEX), /match/);
  for (const target of ["universal", "darwin-universal", "linux-x64-extra"]) {
    assert.throws(() => composeManifest({ ...RELEASE, target }, INDEX), /target/);
  }
  for (const bad of [`${RT}universal`, "@evil/penguin-runtime-node-linux-x64"]) {
    assert.throws(() => composeManifest(withRt(bad), extraIdx), /runtime role/);
  }
  const disguised = [...PACKAGES, { role: "plugin", name: darwinRt, version: "24.14.1" }];
  assert.throws(() => composeManifest({ ...RELEASE, packages: disguised }, extraIdx), /runtime/);
  assert.throws(() => composeManifest(withRt(`${RT}win32-x64`, "win32-x64"), INDEX), /not found/);
});

it("discriminates library module plugins via generated ifaces.json and preserves destDir on missing outputs", async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-app-plugins-disc-"));
  try {
    fs.mkdirSync(path.join(work, "packages", "server"), { recursive: true });
    fs.writeFileSync(
      path.join(work, "packages", "server", "package.json"),
      JSON.stringify({
        name: "@prismshadow/penguin-server",
        dependencies: {
          "@prismshadow/penguin-library-mod": "workspace:*",
          "@prismshadow/penguin-library-content": "workspace:*",
          "@prismshadow/penguin-library-plain": "workspace:*",
        },
      }),
    );
    const writeLib = (slug, files, ifaces) => {
      const dir = path.join(work, "library", slug);
      fs.mkdirSync(path.join(dir, "dist"), { recursive: true });
      fs.writeFileSync(
        path.join(dir, "package.json"),
        JSON.stringify({ name: `@prismshadow/penguin-library-${slug}`, version: "0.2.23", files }),
      );
      fs.writeFileSync(path.join(dir, "dist", "index.js"), "export default { modules: [] };\n");
      if (ifaces !== undefined) {
        fs.writeFileSync(path.join(dir, "ifaces.json"), JSON.stringify(ifaces));
      }
    };
    writeLib("mod", ["dist", "./ifaces.json"], {
      ifaces: {},
      types: {},
      modules: {},
      plugin: { modules: ["DemoModule"], replaces: [] },
    });
    writeLib("content", ["dist", "ifaces.json"], {
      ifaces: {},
      types: {},
      modules: {},
      plugin: { modules: [], replaces: [] },
    });
    writeLib("plain", ["dist"], {
      ifaces: {},
      types: {},
      modules: {},
      plugin: { modules: ["StaleModule"], replaces: [] },
    });

    const found = libraryPluginPackages(work);
    assert.deepEqual(
      found.map((x) => x.name),
      ["@prismshadow/penguin-library-mod"],
    );

    const dest = path.join(work, "staged");
    fs.mkdirSync(dest, { recursive: true });
    fs.writeFileSync(path.join(dest, "keep.txt"), "intact");
    const table = path.join(work, "library", "mod", "ifaces.json");
    const original = fs.readFileSync(table);
    fs.rmSync(table);
    assert.throws(() => libraryPluginPackages(work), /missing generated ifaces\.json/);
    fs.writeFileSync(table, original);

    fs.rmSync(path.join(work, "library", "mod", "dist", "index.js"));
    await assert.rejects(() => stageAppPlugins(dest, found), /missing built artifact/);
    assert.equal(fs.readFileSync(path.join(dest, "keep.txt"), "utf8"), "intact");
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});
