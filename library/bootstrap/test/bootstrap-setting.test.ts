import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, it, onTestFinished } from "vitest";
import * as tar from "tar";
import { installPackageTarballToDirectory } from "../src/tarball.js";

const name = "@prismshadow/penguin-library-setting";
const options = { expectedTop: "package", admissionMode: "entry-closure" } as const;

it("checks the static imports of the selected ESM entry, including local chunks", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "bootstrap-entry-"));
  onTestFinished(() => fs.rm(dir, { recursive: true, force: true }));
  const pkg = path.join(dir, "package");
  await fs.mkdir(pkg);
  const manifest = {
    name,
    version: "1.0.0",
    type: "module",
    exports: "./entry.js",
    dependencies: { hono: "^4" },
  };
  const load = async (
    id: string,
    overrides = {},
    entry = 'export * from "./chunk.js";',
    chunk = "export {};",
  ) => {
    await fs.writeFile(
      path.join(pkg, "package.json"),
      JSON.stringify({ ...manifest, ...overrides }),
    );
    await fs.writeFile(path.join(pkg, "entry.js"), entry);
    await fs.writeFile(path.join(pkg, "chunk.js"), chunk);
    const file = path.join(dir, id + ".tgz");
    await tar.c({ gzip: true, cwd: dir, file }, ["package"]);
    return installPackageTarballToDirectory(file, path.join(dir, id), name, {
      ...options,
      expectedVersion: "1.0.0",
    });
  };
  await expect(load("direct", {}, 'import "hono"')).rejects.toThrow(
    /unresolved external dependency "hono"/,
  );
  await expect(load("nested", {}, undefined, 'import "hono"')).rejects.toThrow(
    /unresolved external dependency "hono"/,
  );
  await expect(load("cjs", { type: "commonjs" })).rejects.toThrow(/must be an ES module/);
  await expect(load("missing", { exports: "./other.js" })).rejects.toThrow(/does not exist/);
  await load("implicit", { exports: undefined, main: "entry" });
  await expect(load("outside", { exports: "../other.js" })).rejects.toThrow(/invalid root entry/);
  await expect(load("subpath", { exports: { "./sub": "./entry.js" } })).rejects.toThrow(
    /invalid root entry/,
  );
  await expect(load("script", { scripts: { postinstall: "echo unused" } })).rejects.toThrow(
    /install scripts/,
  );
  await expect(load("version", { version: "2.0.0" })).rejects.toThrow(
    /not the .* that was asked for/,
  );
  await load(
    "lazy",
    {},
    undefined,
    'import { createRequire } from "node:module"; export const lazy = (m) => import(m);',
  );
});
