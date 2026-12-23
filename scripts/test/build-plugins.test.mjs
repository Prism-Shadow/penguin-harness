/**
 * Which plugin packages the build ships in the builtin prefix:
 * - every package with a code entry, and none without one (content only, or with a CLI module,
 *   which is compiled into the CLI);
 * - entry points declared with exports as well as main.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, it } from "node:test";
import { pluginPackages } from "../build-plugins.mjs";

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
  plugin("content-with-cli", {
    name: "@penguinharness/content-with-cli",
    version: "1.0.0",
    exports: { "./cli": "./src/cli/index.ts", "./package.json": "./package.json" },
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
