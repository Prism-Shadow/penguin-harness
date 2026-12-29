import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  pluginsPrefix,
  prefixDependencies,
  BUILTIN_ARCHIVE_PREFIX,
  isBuiltinStagedInPrefix,
} from "../src/install.js";
import { installBuiltinPackage } from "../src/builtins.js";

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

describe("builtin installation", () => {
  it("installs builtins via prefix archives into package.json, prunes old archives on update, and preserves operator overrides", async () => {
    const root = await makeTempDir();
    const src = await makeTempDir();
    await fs.writeFile(
      path.join(src, "package.json"),
      JSON.stringify({ name: "@acme/demo", version: "1.0.0", main: "./index.js" }),
      "utf8",
    );
    await fs.writeFile(path.join(src, "index.js"), "export default { modules: [] };\n", "utf8");

    const prefix = pluginsPrefix(root);
    await installBuiltinPackage(root, "@acme/demo", src);
    const destDir = path.join(prefix, "node_modules", "@acme", "demo");
    expect(await isBuiltinStagedInPrefix(prefix, "@acme/demo")).toBe(true);
    const firstSpec = (await prefixDependencies(prefix))["@acme/demo"];
    expect(firstSpec).toMatch(new RegExp(`^${BUILTIN_ARCHIVE_PREFIX}`));
    expect(await fs.readdir(path.join(prefix, "archives"))).toEqual([
      path.basename(firstSpec!.slice("file:".length)),
    ]);
    await fs.writeFile(path.join(src, "chunk.js"), "export const x = 2;\n", "utf8");
    await installBuiltinPackage(root, "@acme/demo", src);
    expect(await fs.readFile(path.join(destDir, "chunk.js"), "utf8")).toBe("export const x = 2;\n");
    const secondSpec = (await prefixDependencies(prefix))["@acme/demo"];
    expect(secondSpec).not.toBe(firstSpec);
    expect(await fs.readdir(path.join(prefix, "archives"))).toEqual([
      path.basename(secondSpec!.slice("file:".length)),
    ]);

    const entry = path.join(src, "index.js");
    await fs.writeFile(entry, "export default 2;");
    await fs.utimes(entry, 1700000000, 1700000000);
    await installBuiltinPackage(root, "@acme/demo", src);
    expect(await fs.readFile(path.join(destDir, "index.js"), "utf8")).toBe("export default 2;");

    // An optional builtin yields to an operator install. A required one must fail before swapping.
    await fs.writeFile(
      path.join(prefix, "package.json"),
      JSON.stringify({
        name: "penguin-plugins",
        private: true,
        dependencies: { "@acme/demo": "^1.0.0" },
      }),
      "utf8",
    );
    await fs.writeFile(path.join(destDir, "index.js"), "export default { custom: true };\n");
    await installBuiltinPackage(root, "@acme/demo", src);
    await expect(
      installBuiltinPackage(root, "@acme/demo", src, { required: true }),
    ).rejects.toThrow(/conflicts/);
    expect(await isBuiltinStagedInPrefix(prefix, "@acme/demo")).toBe(false);
    expect(await fs.readFile(path.join(destDir, "index.js"), "utf8")).toBe(
      "export default { custom: true };\n",
    );
  });
});
