import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { unpackReleasePin } from "../src/direct-install.js";

it("stages the published Setting package from its exact pin without installing npm dependencies", async () => {
  const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), "release-"));
  try {
    const [setting] = JSON.parse(
      execFileSync("npm", ["pack", "--json", "--pack-destination", homeDir], {
        cwd: path.resolve(import.meta.dirname, "../../../library/setting"),
        encoding: "utf8",
      }),
    );
    const archive = await fs.readFile(path.join(homeDir, setting.filename));
    const dest = path.join(homeDir, setting.name);
    const registry = "https://registry.invalid";
    vi.stubGlobal("fetch", async () => new Response(new Uint8Array(archive)));
    await expect(
      unpackReleasePin(registry, { ...setting, name: "@prismshadow/penguin-library-db" }, dest),
    ).rejects.toThrow("package.json");
    await unpackReleasePin(registry, { ...setting, role: "library" }, dest);
    expect(JSON.parse(await fs.readFile(path.join(dest, "package.json"), "utf8"))).toMatchObject({
      name: setting.name,
      version: setting.version,
    });
    expect(await fs.readFile(path.join(dest, "dist/index.js"))).toEqual(
      await fs.readFile(path.resolve(import.meta.dirname, "../../setting/dist/app-plugin.js")),
    );
  } finally {
    vi.unstubAllGlobals();
    await fs.rm(homeDir, { recursive: true, force: true });
  }
}, 30000);
