/**
 * A plugin's pack is taken again exactly while everything it was made from is the same.
 *
 * - Given packs of two plugins, when nothing changed, then none is built; when one plugin's
 *   sources change, then that one alone is built, and the order of the packs stays.
 * - Given a plugin that bundles another package's source, when that source changes, a file appears
 *   beside it, or a third-party package it resolves to is locked at other bytes, then it is built
 *   again, and a plugin that uses none of that is not.
 * - Given a bundled package was built another way from the same sources, or its manifest or the
 *   compiler settings above it changed, then what bundles it is built again.
 * - Given the root's licence or manifest changed, then every plugin is packed again.
 * - Given a built file that no metafile names, then the pack is used once and not kept.
 * - Given a workspace package a plugin names has another version, then the plugin is packed again.
 * - Given a bundled package whose built files are older than its sources, a table nothing recorded,
 *   or a change during the build, then the pack is used once and not kept.
 * - Given another build empties a plugin's `dist/` before or while it is packed, and has written it
 *   again by the end, then the build fails, naming the file, and no pack of it is kept; given a
 *   plugin's own `prepack` writes a built file again, or a metafile is written again the same, then
 *   the pack is kept.
 * - Given a kept tarball that was damaged, then it is made again.
 * - Given pnpm lists a package's workspace dependencies in another order, then it is the same
 *   content; given any other difference, then it is not.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, test } from "node:test";
import { pluginPacks } from "../lib/plugin-packs.mjs";
import { tableRun } from "../lib/table-runs.mjs";

const tar = createRequire(
  path.join(import.meta.dirname, "..", "..", "packages", "server", "package.json"),
)("tar");
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "plugin-packs-")));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));

let root;
let built;
let reversed;
const at = (rel) => path.join(root, rel);
const write = (rel, text) => {
  fs.mkdirSync(path.dirname(at(rel)), { recursive: true });
  fs.writeFileSync(at(rel), typeof text === "string" ? text : JSON.stringify(text));
};
const read = (rel) => fs.readFileSync(at(rel), "utf8");

/** Two plugins: `alone` holds its own code, `host` bundles library/http, which uses `hono`. */
function lockfile({ hono = "sha512-one" } = {}) {
  const workspace = { specifier: "workspace:*", version: "link:../../library/http" };
  write("pnpm-lock.yaml", {
    importers: {
      ".": {},
      "library/http": { dependencies: { hono: { specifier: "^4", version: "4.0.0" } } },
      "plugins/alone": { devDependencies: { tool: { specifier: "^1", version: "1.0.0" } } },
      "plugins/host": { devDependencies: { "@p/http": workspace } },
    },
    packages: {
      "hono@4.0.0": { resolution: { integrity: hono } },
      "tool@1.0.0": { resolution: { integrity: "sha512-tool" } },
    },
    snapshots: { "hono@4.0.0": {}, "tool@1.0.0": {} },
  });
}
const plugins = () =>
  ["alone", "host"].map((name) => ({
    name: `@p/${name}`,
    version: "1.0.0",
    dir: at(`plugins/${name}`),
  }));

beforeEach(() => {
  root = fs.mkdtempSync(path.join(TMP, "repo-"));
  built = [];
  reversed = false;
  lockfile();
  write("scripts/tool.mjs", "");
  write("library/http/package.json", { name: "@p/http", version: "0.1.0" });
  write("library/http/src/errors.ts", "errors 1");
  write("library/http/tsconfig.json", '{ "extends": "../../tsconfig.base.json" }');
  write("tsconfig.base.json", "{}");
  buildHttp();
  for (const name of ["alone", "host"]) {
    write(`plugins/${name}/package.json`, {
      name: `@p/${name}`,
      version: "1.0.0",
      scripts: { build: "kit build --out ifaces.json" },
      devDependencies:
        name === "host" ? { "@p/http": "workspace:*", "@p/alone": "workspace:*" } : {},
    });
    write(`plugins/${name}/src/index.ts`, `${name} 1`);
  }
});

/** The library's own build, of its present sources. */
const buildHttp = (banner = "") =>
  write("library/http/dist/index.js", `${banner}${read("library/http/src/errors.ts")}`);

/** A plugin's build: its table through the recorder, its bundle with a source map. */
async function buildPlugin(
  name,
  { http = read("library/http/src/errors.ts"), table = true, metafile = true } = {},
) {
  built.push(name);
  const generate = async () => {
    const own = fs.readFileSync(at(`plugins/${name}/package.json`), "utf8");
    fs.writeFileSync(at(`plugins/${name}/ifaces.json`), own);
  };
  const argv = ["build", "--out", `plugins/${name}/ifaces.json`];
  if (table) await tableRun({ argv, cwd: root, root, generate });
  else await generate();
  const own = read(`plugins/${name}/src/index.ts`);
  const bundles = name === "host" ? { "../../../library/http/src/errors.ts": http } : {};
  const sources = { "../src/index.ts": own, ...bundles };
  write(`plugins/${name}/dist/index.js`, Object.values(sources).join("\n"));
  write(`plugins/${name}/dist/index.js.map`, {
    sources: Object.keys(sources),
    sourcesContent: Object.values(sources),
  });
  if (!metafile) return;
  const inputs = {
    "src/index.ts": {},
    ...(name === "host" && { "../../library/http/dist/index.js": {} }),
  };
  write(`plugins/${name}/dist/metafile-esm.json`, { inputs, outputs: { "dist/index.js": {} } });
}

/** `pnpm pack`: the built files and the manifest, with the versions of what it names. */
async function pack({ name, dir }, into) {
  const stage = fs.mkdtempSync(path.join(TMP, "stage-"));
  // As the plugins' `files` lists say.
  const filter = (from) => !path.basename(from).startsWith("metafile-");
  fs.cpSync(path.join(dir, "dist"), path.join(stage, "package", "dist"), {
    recursive: true,
    filter,
  });
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  const named = Object.keys(manifest.devDependencies).map((dep) => {
    const from = dep === "@p/http" ? "library/http" : "plugins/alone";
    return [dep, JSON.parse(read(`${from}/package.json`)).version];
  });
  if (reversed) named.reverse();
  manifest.devDependencies = Object.fromEntries(named);
  fs.writeFileSync(path.join(stage, "package", "package.json"), JSON.stringify(manifest));
  const file = path.join(into, `${name.slice(3)}.tgz`);
  await tar.c({ gzip: true, file, cwd: stage, portable: true }, ["package"]);
  return file;
}

async function packs(
  build = async (missing) => {
    for (const { name } of missing) await buildPlugin(name.slice(3));
  },
  packOne = pack,
) {
  built = [];
  const all = pluginPacks({
    root,
    store: at("store"),
    facts: [],
    typed: false,
    build,
    pack: packOne,
    parallel: 2,
  });
  const made = await all.all(plugins(), await all.kept(plugins()));
  await all.tidy(made);
  assert.deepEqual(
    made.map((p) => p.name),
    ["@p/alone", "@p/host"],
  );
  return made;
}

test("an unchanged set builds nothing, one changed plugin that one alone", async () => {
  const first = await packs();
  assert.deepEqual(built, ["alone", "host"]);
  assert.deepEqual(
    first.map((p) => p.reads.unknown),
    [undefined, undefined],
  );
  const again = await packs();
  assert.deepEqual(built, []);
  assert.deepEqual(
    again.map((p) => p.file),
    first.map((p) => p.file),
  );
  write("plugins/alone/src/index.ts", "alone 2");
  const [alone] = await packs();
  assert.deepEqual(built, ["alone"]);
  assert.notEqual(alone.content, first[0].content);
  write("plugins/alone/src/index.ts", "alone 1");
  assert.equal((await packs())[0].file, first[0].file);
  assert.deepEqual(built, []);
});

for (const [what, change] of [
  ["a source it bundles", () => write("library/http/src/errors.ts", "errors 2")],
  ["how a package it bundles is built, its sources the same", () => buildHttp("/* another way */")],
  [
    "the manifest of a package it bundles",
    () =>
      write("library/http/package.json", { name: "@p/http", version: "0.1.0", sideEffects: false }),
  ],
  [
    "the compiler settings above it",
    () => write("tsconfig.base.json", '{ "compilerOptions": {} }'),
  ],
  ["a new file beside one", () => write("library/http/src/errors.tsx", "found first")],
  ["a third-party package's bytes", () => lockfile({ hono: "sha512-two" })],
  [
    "the version of a package it names",
    () => write("library/http/package.json", { name: "@p/http", version: "0.2.0" }),
  ],
]) {
  test(`built again after a change to ${what}, and no other plugin is`, async () => {
    await packs();
    change();
    await packs();
    assert.deepEqual(built, ["host"]);
    await packs();
    assert.deepEqual(built, []);
  });
}

for (const file of ["scripts/tool.mjs", "LICENSE", "package.json", "pnpm-workspace.yaml"]) {
  test(`a change to ${file} builds everything`, async () => {
    write(file, "{}");
    await packs();
    write(file, '{ "changed": true }');
    await packs();
    assert.deepEqual(built, ["alone", "host"]);
    await packs();
    assert.deepEqual(built, []);
  });
}

for (const [what, build] of [
  ["bundled a build older than its sources", () => buildPlugin("host", { http: "errors 0" })],
  ["has a built file no metafile names", () => buildPlugin("host", { metafile: false })],
  ["has a table nothing recorded", () => buildPlugin("host", { table: false })],
  [
    "changed while it was built",
    async () => {
      await buildPlugin("host");
      write("plugins/host/src/index.ts", "host, edited meanwhile");
    },
  ],
]) {
  test(`a pack that ${what} is used and not kept`, async () => {
    await buildPlugin("alone");
    const [, host] = await packs(async () => {
      await buildPlugin("alone");
      await build();
    });
    assert.ok(host.reads.unknown);
    assert.ok(fs.existsSync(host.file));
    const [, next] = await packs();
    assert.deepEqual(built, ["host"]);
    assert.equal(next.reads.unknown, undefined);
  });
}

/** `pack`, with what another build does in the same checkout before it and after it. */
const packedDuring =
  (before, after = () => {}) =>
  async (plugin, into) => {
    if (plugin.name === "@p/host") before();
    const file = await pack(plugin, into);
    if (plugin.name === "@p/host") after();
    return file;
  };
const BUNDLE = "plugins/host/dist/index.js";

test("a file another build takes away while a plugin is packed fails the build", async () => {
  let bytes;
  const takeAway = () => {
    bytes = read(BUNDLE);
    fs.rmSync(at(BUNDLE));
  };
  const during = packedDuring(takeAway, () => write(BUNDLE, bytes));
  await assert.rejects(
    packs(undefined, during),
    /^Error: @p\/host: dist\/index\.js changed while it was packed\. Does another build run/,
  );
  await packs();
  assert.ok(built.includes("host"));
  const [, host] = await packs();
  assert.deepEqual(built, []);
  const files = [];
  await tar.t({ file: host.file, onReadEntry: (entry) => files.push(entry.path) });
  assert.ok(files.includes("package/dist/index.js"));
});

test("a file another build adds while a plugin is packed fails the build", async () => {
  const during = packedDuring(() => write("plugins/host/dist/chunk.js", ""));
  await assert.rejects(packs(undefined, during), /dist\/chunk\.js changed while it was packed/);
});

test("a file another build took away before a plugin is packed fails the build", async () => {
  await assert.rejects(
    packs(async () => {
      await buildPlugin("alone");
      await buildPlugin("host");
      fs.rmSync(at(BUNDLE));
    }),
    /^Error: @p\/host: dist\/index\.js is missing after the build\./,
  );
});

test("a built file that a plugin's own prepack writes again is no other build's", async () => {
  const [, host] = await packs(
    undefined,
    packedDuring(() => write(BUNDLE, `${read(BUNDLE)} for every platform`)),
  );
  assert.equal(host.reads.unknown, undefined);
});

test("a metafile written again with the same content is no other build's", async () => {
  const metafile = "plugins/host/dist/metafile-esm.json";
  const again = (text) => {
    fs.rmSync(at(metafile));
    write(metafile, text);
  };
  const [, host] = await packs(
    undefined,
    packedDuring(() => again(read(metafile))),
  );
  assert.equal(host.reads.unknown, undefined);
  fs.rmSync(at("store"), { recursive: true });
  await assert.rejects(
    packs(
      undefined,
      packedDuring(() => again(`${read(metafile)} `)),
    ),
    /dist\/metafile-esm\.json changed while it was packed/,
  );
});

test("a damaged tarball is made again", async () => {
  const [alone] = await packs();
  fs.appendFileSync(alone.file, "x");
  await packs();
  assert.deepEqual(built, ["alone"]);
});

test("the order a manifest lists packages in is no difference in content", async () => {
  const [, one] = await packs();
  fs.rmSync(at("store"), { recursive: true });
  reversed = true;
  const [, two] = await packs();
  assert.notDeepEqual(fs.readFileSync(two.file), undefined);
  assert.equal(two.content, one.content);
  assert.notEqual(two.integrity, one.integrity);
});
