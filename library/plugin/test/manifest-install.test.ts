import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { openRelease } from "../src/release.js";

it("updates only Setting on an installed Home and restores it on rejected activation", async () => {
  const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), "release-"));
  const installDir = path.join(homeDir, "install");
  const plugins = path.join(installDir, "app-plugins");
  const manifestPath = path.join(homeDir, "manifest.json");
  const marker = path.join(installDir, "installed-manifest.json");
  const target = process.platform + "-" + process.arch;
  const db = "@prismshadow/penguin-library-db";
  const main = "@penguinharness/onboarding";
  const integrity = "sha512-" + createHash("sha512").update("previous").digest("base64");
  try {
    const [setting] = JSON.parse(
      execFileSync("npm", ["pack", "--json", "--pack-destination", homeDir], {
        cwd: path.resolve(import.meta.dirname, "../../../library/setting"),
        encoding: "utf8",
      }),
    );
    const archive = await fs.readFile(path.join(homeDir, setting.filename));
    const packages = [
      ["runtime", "@prismshadow/penguin-runtime-node-" + target],
      ["host", "@prismshadow/penguin-server"],
      ["web", "web"],
      ["plugin", main],
      ["library", db],
      ["library", setting.name],
    ].map(([role, name]) => ({ role, name, integrity, version: "0.0.1" }));
    const release = { schemaVersion: 1, version: "1.0.0", target, main, packages };
    for (const name of [db, main, setting.name]) {
      await fs.mkdir(path.join(plugins, name), { recursive: true });
      await fs.writeFile(
        path.join(plugins, name, "package.json"),
        JSON.stringify({ name, version: "0.0.1" }),
      );
    }
    await fs.mkdir(path.join(installDir, "web-dist"));
    await fs.writeFile(path.join(installDir, "web-dist/index.html"), "old web");
    await fs.writeFile(marker, JSON.stringify(release));
    const before = await fs.readFile(marker, "utf8");
    Object.assign(packages.at(-1)!, { version: setting.version, integrity: setting.integrity });
    await fs.writeFile(manifestPath, JSON.stringify(release));
    const fetchPin = vi.fn(async () => new Response(new Uint8Array(archive)));
    vi.stubGlobal("fetch", fetchPin);
    vi.stubEnv("PENGUIN_RELEASE_MANIFEST", manifestPath);
    vi.stubEnv("PENGUIN_RELEASE_REGISTRY", "https://registry.invalid");
    const install = (await openRelease(homeDir, db, false))?.update;
    expect(install?.coreOnly()).toBe(false);
    const version = async () =>
      JSON.parse(await fs.readFile(path.join(plugins, setting.name, "package.json"), "utf8"))
        .version;
    await expect(
      install!.start(async (change) => {
        expect(await version()).toBe("0.0.1");
        await change.write();
        expect(await version()).toBe(setting.version);
        await change.undo();
        return false;
      }),
    ).rejects.toThrow("activation rejected");
    expect(fetchPin).toHaveBeenCalledTimes(1);
    expect(await version()).toBe("0.0.1");
    expect(await fs.readFile(marker, "utf8")).toBe(before);
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await fs.rm(homeDir, { recursive: true, force: true });
  }
}, 30000);
