/**
 * Which plugin packages the build ships in the builtin prefix:
 * - every package with a code entry, and none without one (content only);
 * - entry points declared with exports as well as main.
 *
 * And when: the desktop app's build makes the prefix, so each of them is built before it. Two
 * builds of one plugin at once would take each other's files away.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, it } from "node:test";
import { pluginPackages } from "../build-plugins.mjs";
import { offlineCandidates } from "../lib/offline-archives.mjs";

const ROOT = path.resolve(import.meta.dirname, "..", "..");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-build-plugins-"));
after(() => fs.rmSync(dir, { recursive: true, force: true }));

function plugin(name, manifest) {
  fs.mkdirSync(path.join(dir, "plugins", name), { recursive: true });
  fs.writeFileSync(path.join(dir, "plugins", name, "package.json"), JSON.stringify(manifest));
}

it("ships code plugins declared with main or exports", async () => {
  plugin("sandbox-x", {
    name: "@penguinharness/sandbox-x",
    version: "1.0.0",
    main: "./dist/index.js",
  });
  plugin("skills-only", { name: "@penguinharness/skills-only", version: "1.0.0" });
  plugin("computer-use", {
    name: "@penguinharness/computer-use",
    version: "1.0.0",
    exports: { ".": { import: "./dist/index.js" } },
  });
  plugin("private-native", {
    name: "@penguinharness/private-native",
    version: "1.0.0",
    private: true,
    main: "./dist/index.js",
  });
  const shipped = (await pluginPackages(dir)).map((p) => p.name);
  assert.deepEqual(shipped, ["@penguinharness/computer-use", "@penguinharness/sandbox-x"]);
});

it("no package's build builds the plugins a second time", () => {
  // The desktop app packs them; another build of them in the same run would empty their `dist/`.
  for (const name of fs.readdirSync(path.join(ROOT, "packages"))) {
    const dir = path.join(ROOT, "packages", name);
    const file = path.join(dir, "package.json");
    if (!fs.existsSync(file)) continue;
    const build = JSON.parse(fs.readFileSync(file, "utf8")).scripts?.build ?? "";
    const scripts = [...build.matchAll(/\bnode (\S+\.mjs)/g)].map(([, script]) => script);
    for (const text of [build, ...scripts.map((s) => fs.readFileSync(path.join(dir, s), "utf8"))]) {
      assert.doesNotMatch(text.replace(/^ \*.*$/gm, ""), /plugins\/\*/, `packages/${name}`);
    }
  }
});

it("every plugin the desktop app ships is built before the desktop app", async () => {
  const manifests = new Map();
  for (const group of ["packages", "library", "plugins"]) {
    for (const name of fs.readdirSync(path.join(ROOT, group))) {
      const file = path.join(ROOT, group, name, "package.json");
      if (!fs.existsSync(file)) continue;
      const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
      manifests.set(manifest.name, manifest);
    }
  }
  const before = new Set(["@prismshadow/penguin-desktop"]);
  for (const name of before) {
    const { dependencies, devDependencies } = manifests.get(name);
    for (const dep of Object.keys({ ...dependencies, ...devDependencies })) {
      if (manifests.has(dep)) before.add(dep);
    }
  }
  const shipped = await pluginPackages(ROOT);
  const offline = await offlineCandidates({
    pluginsSrc: path.join(ROOT, "plugins"),
    indexFile: path.join(ROOT, "library", "plugin", "src", "builtin-index.json"),
    shipped: new Set(shipped.map(({ name }) => name)),
  });
  const names = [...shipped, ...offline].map(({ name }) => name);
  assert.deepEqual(
    names.filter((name) => !before.has(name)),
    [],
    "add each to the devDependencies of packages/desktop",
  );
});
