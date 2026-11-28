/**
 * Staging the built-in Benchmark catalogue (scripts/build-benchmarks.mjs):
 * - Given a packages directory and an include list, only the packages the list matches are
 *   staged, and catalog.json describes that same set.
 * - An include pattern that matches no package fails the build and stages nothing.
 */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { stageCatalog } from "../build-benchmarks.mjs";

async function scratch(fn) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "build-benchmarks-"));
  try {
    return await fn(root);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

async function writePackage(packages, id) {
  const dir = path.join(packages, id);
  await fs.mkdir(path.join(dir, "CASE-001-first", "statement"), { recursive: true });
  await fs.mkdir(path.join(dir, "CASE-001-first", "rubric"), { recursive: true });
  await fs.writeFile(path.join(dir, "benchmark_config.toml"), `id = "${id}"\ntitle = "${id}"\n`);
  await fs.writeFile(path.join(dir, "CASE-001-first", "statement", "README.md"), "# First\n");
  await fs.writeFile(path.join(dir, "CASE-001-first", "rubric", "README.md"), "- 100 pts\n");
}

async function fixture(root) {
  const packages = path.join(root, "packages");
  for (const id of ["keep-a", "keep-b", "keep-extra-1", "drop-me", "other"])
    await writePackage(packages, id);
  await fs.mkdir(path.join(packages, "not-a-package"));
  return { packages, staged: path.join(root, "staged") };
}

it("stages only the packages the include list matches, and catalogs the same set", () =>
  scratch(async (root) => {
    const { packages, staged } = await fixture(root);
    await fs.mkdir(staged);

    const catalog = await stageCatalog(packages, staged, ["keep-a", "keep-extra-*", "keep-b"]);

    const ids = ["keep-a", "keep-b", "keep-extra-1"];
    assert.deepEqual(
      catalog.map((entry) => entry.id),
      ids,
    );
    assert.deepEqual((await fs.readdir(staged)).sort(), [...ids, "catalog.json"].sort());
    const written = JSON.parse(await fs.readFile(path.join(staged, "catalog.json"), "utf8"));
    assert.deepEqual(
      written.map((entry) => entry.id),
      ids,
    );
    assert.equal(
      await fs.readFile(
        path.join(staged, "keep-a", "CASE-001-first", "rubric", "README.md"),
        "utf8",
      ),
      "- 100 pts\n",
    );
  }));

it("fails on an include pattern that matches no package", () =>
  scratch(async (root) => {
    const { packages, staged } = await fixture(root);
    await fs.mkdir(staged);

    await assert.rejects(stageCatalog(packages, staged, ["keep-a", "renamed-*"]), /renamed-\*/);
    assert.deepEqual(await fs.readdir(staged), []);
  }));
