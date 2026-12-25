import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  PLUGINS_LOCK_VERSION,
  formatPluginsLock,
  isStagedBuiltinPackage,
  parsePluginsLock,
  pluginsLockPath,
  readPluginsLock,
  resolvePluginsLockEntries,
  stageBuiltinPackage,
  writePluginsLock,
  type PluginsLock,
} from "../src/plugins-lock.js";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-plugins-lock-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    await fs.rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("plugins.lock", () => {
  const sample: PluginsLock = {
    version: PLUGINS_LOCK_VERSION,
    plugins: [
      {
        name: "@prismshadow/penguin-library-setting",
        version: "0.2.23",
        integrity: "sha512-abc123==",
      },
    ],
  };

  it("round-trips minimal [[plugins]] TOML and rejects invalid inputs", async () => {
    const rendered = formatPluginsLock(sample);
    expect(rendered).toContain("version = 1");
    expect(rendered).toContain("[[plugins]]");
    expect(rendered).not.toMatch(/source|machine_id|app_plugins/);
    expect(parsePluginsLock(rendered)).toEqual(sample);

    expect(parsePluginsLock("version = 1\n")).toEqual({ version: 1, plugins: [] });
    expect(parsePluginsLock("not = [valid toml")).toBeNull();
    expect(parsePluginsLock("version = 2\nplugins = []\n")).toBeNull();
    expect(
      parsePluginsLock('version = 1\n[[plugins]]\nname = "@a/one"\nversion = "1.0.0"\n'),
    ).toBeNull();

    const root = await makeTempDir();
    expect(await readPluginsLock(root)).toBeNull();
    await writePluginsLock(root, sample);
    expect(await readPluginsLock(root)).toEqual(sample);

    const warnings: string[] = [];
    await fs.writeFile(pluginsLockPath(root), "broken = [", "utf8");
    expect(await readPluginsLock(root, (line) => warnings.push(line))).toBeNull();
    expect(warnings).toHaveLength(1);
  });

  it("stages builtins into <root>/plugins/node_modules/, updates on change, and preserves operator overrides", async () => {
    const root = await makeTempDir();
    const src = await makeTempDir();
    await fs.writeFile(
      path.join(src, "package.json"),
      JSON.stringify({ name: "@acme/demo", version: "1.0.0", main: "./index.js" }),
      "utf8",
    );
    await fs.writeFile(path.join(src, "index.js"), "export default { modules: [] };\n", "utf8");

    const staged = await stageBuiltinPackage(root, "@acme/demo", src);
    const destDir = path.join(root, "plugins", "node_modules", "@acme", "demo");
    expect(isStagedBuiltinPackage(destDir)).toBe(true);
    expect(staged).toEqual({
      name: "@acme/demo",
      version: "1.0.0",
      integrity: expect.stringMatching(/^sha512-[A-Za-z0-9+/]+={0,2}$/),
    });
    expect(await resolvePluginsLockEntries(root, ["@acme/demo", "@acme/missing"])).toEqual([
      staged,
    ]);

    // Changing any file in source updates the staged copy and integrity digest.
    await fs.writeFile(path.join(src, "chunk.js"), "export const x = 2;\n", "utf8");
    const updated = await stageBuiltinPackage(root, "@acme/demo", src);
    expect(updated.integrity).not.toBe(staged.integrity);
    expect(await fs.readFile(path.join(destDir, "chunk.js"), "utf8")).toBe("export const x = 2;\n");

    // An operator override (no .penguin-builtin marker) is preserved when overwriteUser is false.
    await fs.rm(path.join(destDir, ".penguin-builtin"));
    await fs.writeFile(path.join(destDir, "index.js"), "export default { custom: true };\n");
    await stageBuiltinPackage(root, "@acme/demo", src);
    expect(isStagedBuiltinPackage(destDir)).toBe(false);
    expect(await fs.readFile(path.join(destDir, "index.js"), "utf8")).toBe(
      "export default { custom: true };\n",
    );
  });
});
