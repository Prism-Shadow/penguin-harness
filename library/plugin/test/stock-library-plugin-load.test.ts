import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, it, onTestFinished } from "vitest";
import { libraryParts, packageEntry } from "@prismshadow/penguin-core";
import { resolveRootEntryPath } from "@prismshadow/penguin-library-bootstrap/tarball";
import { loadPluginSpecifiers, type PluginBase } from "../src/loader.js";
import { vetPluginDirectory } from "../src/vet.js";
import { writeClassPackage } from "./fixtures/plugin-fixtures.js";

async function scratch() {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "penguin-entry-")));
  onTestFinished(() => fs.rm(root, { recursive: true, force: true }));
  return root;
}

it.each(["flat", "npm"])("%s: boot the first matching root condition, never ./plugin", async (layout) => {
  const root = await scratch();
  const name = "@example/dual";
  const file = path.join(root, "package.json");
  await fs.writeFile(file, JSON.stringify({ private: true, dependencies: { [name]: "1.0.0" } }));
  const flat = layout === "flat";
  const dir = path.join(root, flat ? "" : "node_modules", name);
  const base: PluginBase = flat ? { file, builtin: true, flat: true } : { file, builtin: false };
  const load = () => loadPluginSpecifiers([name], [base], { strict: true });

  // Both targets are runnable. Only the selected root may satisfy the declaration.
  const exports = { ".": { node: "./node.js", import: "./other.js" }, "./plugin": "./other.js" };
  const other = await writeClassPackage(dir, { name, module: "Example", main: "./other.js", exports });
  const entry = path.join(dir, "node.js");
  await fs.copyFile(other, entry);
  expect(resolveRootEntryPath({ exports })).toBe("node.js");
  expect(packageEntry(dir)).toBe(entry);
  expect(vetPluginDirectory(dir)).toMatchObject({ ok: true, modules: true });
  expect(libraryParts(dir).modules).toBe(true);
  expect((await load()).loaded[0]?.file).toBe(entry);

  await fs.unlink(entry);
  expect(vetPluginDirectory(dir).ok).toBe(false);
  expect(libraryParts(dir).modules).toBe(false);
  expect((await load()).failed.has(name)).toBe(true);
});

it("discovers an ordinary dependency without importing its code", async () => {
  const dir = await scratch();
  await fs.writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "plain", main: "index.js" }));
  await fs.writeFile(path.join(dir, "index.js"), 'throw Error("not a discovery hook")');
  expect(vetPluginDirectory(dir)).toEqual({ ok: true, library: false, modules: false });
  expect(libraryParts(dir).modules).toBe(false);
});
