/** Offline behavior tests for immutable release `manifest.json` composition. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import {
  appPluginsContainerManifest,
  packNpmLibraryPlugins,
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

it("packs stock npm library tarballs with original SHA-512 wired into manifest.json", async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-npm-pack-test-"));
  try {
    const mkLib = (slug, body) => {
      const name = `@prismshadow/penguin-library-${slug}`;
      const dir = path.join(work, "libs", slug);
      fs.mkdirSync(path.join(dir, "dist"), { recursive: true });
      fs.writeFileSync(
        path.join(dir, "package.json"),
        `${JSON.stringify(
          {
            name,
            version: "0.2.23",
            type: "module",
            main: "./dist/index.js",
            exports: {
              ".": { import: "./dist/index.js" },
              "./plugin": { import: "./dist/plugin.js" },
            },
            files: ["dist", "ifaces.json"],
            dependencies: { "@prismshadow/penguin-core": "^0.2.23" },
          },
          null,
          2,
        )}\n`,
      );
      fs.writeFileSync(path.join(dir, "dist", "index.js"), "export const domain = 1;\n");
      fs.writeFileSync(path.join(dir, "dist", "plugin.js"), body);
      fs.writeFileSync(path.join(dir, "ifaces.json"), JSON.stringify({ ifaces: {}, modules: {} }));
      return {
        name,
        version: "0.2.23",
        dir,
        entry: "dist/plugin.js",
        files: ["dist/plugin.js", "ifaces.json"],
      };
    };
    const libs = [
      mkLib("beta", "export default { modules: [] }; // beta\n"),
      mkLib("alpha", "export default { modules: [] }; // alpha\n"),
    ];
    const outDir = path.join(work, "reg");
    const packed = await packNpmLibraryPlugins({ outDir, plugins: libs });
    assert.deepEqual(
      packed.map((p) => p.name),
      ["@prismshadow/penguin-library-alpha", "@prismshadow/penguin-library-beta"],
    );
    assert.notEqual(packed[0].integrity, packed[1].integrity);
    for (const p of packed) {
      const bytes = fs.readFileSync(p.blobPath);
      assert.equal(p.integrity, `sha512-${createHash("sha512").update(bytes).digest("base64")}`);
    }

    const container = appPluginsContainerManifest(packed);
    assert.deepEqual(container, {
      private: true,
      dependencies: {
        "@prismshadow/penguin-library-alpha": "0.2.23",
        "@prismshadow/penguin-library-beta": "0.2.23",
      },
    });

    const basePkgs = PACKAGES.filter((p) => p.role !== "library");
    const rel = {
      version: "0.2.23",
      main: SERVER,
      packages: [
        ...basePkgs,
        ...packed.map(({ role, name, version }) => ({ role, name, version })),
      ],
    };
    const idx = [
      ...INDEX.filter((e) => !e.name.startsWith("@prismshadow/penguin-library-")),
      ...packed.map(({ name, version, integrity }) => ({ name, version, integrity })),
    ];
    const composed = JSON.parse(composeManifest(rel, idx));
    assert.deepEqual(
      composed.packages.filter((p) => p.role === "library"),
      packed.map(({ role, name, version, integrity }) => ({ role, name, version, integrity })),
    );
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
        path.join(dir, "dist", "plugin.js"),
        `export default { slug: "${slug}" };\n`,
      );
      fs.writeFileSync(path.join(dir, "ifaces.json"), JSON.stringify({ ifaces: {}, modules: {} }));
      return {
        name,
        version: "0.2.23",
        dir,
        entry: "dist/plugin.js",
        files: ["dist/plugin.js", "ifaces.json"],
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
