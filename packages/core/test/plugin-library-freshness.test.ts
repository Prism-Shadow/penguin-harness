/**
 * The library's files are the truth whatever it keeps of an earlier read (library-reader.ts,
 * dir-stamp.ts): on a fixture library a temp host package carries (usePushedPluginLibrary), every
 * read after a change on disk lists what the files say now.
 *
 * - Given a listed plugin, when a SKILL.md is rewritten in place to the same length, the next
 *   read lists the new description.
 * - When a file is added beside a skill's SKILL.md, the next read carries it; when it is removed,
 *   the next read no longer does.
 * - When the plugin's icon is replaced, the next read carries the new image.
 * - When the host stops naming the package, the next read no longer lists it.
 * - A plugin that would not read is not remembered as broken: once its file is fixed, the next
 *   read lists it.
 * - Reading twice with nothing changed gives the same read back, without reading the files again.
 * - A package written to a moment ago is read afresh every time: a second write in the same
 *   clock tick could leave its times as they were.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { libraryPlugin, loadLibraryPlugins, usePushedPluginLibrary } from "../src/index.js";
import { libraryHost, pluginPackage, skillFile } from "./helpers/plugin-packages.js";

let root: string;
const pkgDir = () => path.join(root, "node_modules", "@penguinharness", "sample");
const at = (rel: string) => path.join(pkgDir(), rel);

const ICON = (fill: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" fill="${fill}"/></svg>`;

/** Dates every entry under `dir` an hour back: a package that has been on disk a while. */
async function settle(dir: string): Promise<void> {
  const hourAgo = new Date(Date.now() - 3_600_000);
  for (const entry of await fs.readdir(dir, { withFileTypes: true, recursive: true })) {
    await fs.utimes(path.join(entry.parentPath, entry.name), hourAgo, hourAgo);
  }
  await fs.utimes(dir, hourAgo, hourAgo);
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-library-fresh-"));
  await libraryHost(root, {
    "@penguinharness/sample": {
      ...pluginPackage(
        { name: "@penguinharness/sample", version: "1.0.0", description: "Sample." },
        { card: { shortDescription: "Short." }, skills: ["one"] },
      ),
      "skills/one/SKILL.md": skillFile("one", "2026.12.01.1"),
      "icon.svg": ICON("#111111"),
    },
  });
  await settle(root);
  usePushedPluginLibrary(root);
});

afterEach(async () => {
  usePushedPluginLibrary(null);
  await fs.rm(root, { recursive: true, force: true });
});

const skill = () => libraryPlugin("sample")!.skills[0]!;

describe("the library after its files change", () => {
  it("lists a SKILL.md rewritten in place to the same length", async () => {
    expect(skill().description).toBe("Do one.");
    const before = await fs.readFile(at("skills/one/SKILL.md"), "utf8");
    const after = before.replace("Do one.", "Go one.");
    expect(after.length).toBe(before.length);
    await fs.writeFile(at("skills/one/SKILL.md"), after);
    expect(skill().description).toBe("Go one.");
    expect(loadLibraryPlugins()[0]!.skills[0]!.description).toBe("Go one.");
  });

  it("carries a file added beside a skill, and drops it once removed", async () => {
    expect(skill().files).toBeUndefined();
    await fs.mkdir(at("skills/one/reference"), { recursive: true });
    await fs.writeFile(at("skills/one/reference/API.md"), "# API\n");
    expect(skill().files).toEqual({ "reference/API.md": "# API\n" });
    await fs.rm(at("skills/one/reference"), { recursive: true });
    expect(skill().files).toBeUndefined();
  });

  it("carries a replaced icon", async () => {
    const text = (bytes: Uint8Array | undefined) => new TextDecoder().decode(bytes);
    expect(text(libraryPlugin("sample")!.icon?.bytes)).toContain("#111111");
    await fs.writeFile(at("icon.svg"), ICON("#222222"));
    expect(text(libraryPlugin("sample")!.icon?.bytes)).toContain("#222222");
  });

  it("no longer lists a package the host stopped naming", async () => {
    expect(loadLibraryPlugins().map((p) => p.name)).toEqual(["sample"]);
    await fs.writeFile(
      path.join(root, "package.json"),
      JSON.stringify({ name: "fixture-host", private: true, dependencies: {} }),
    );
    expect(loadLibraryPlugins()).toEqual([]);
    expect(libraryPlugin("sample")).toBeUndefined();
  });

  it("lists a plugin once the file that broke it is fixed", async () => {
    await fs.writeFile(at("skills/one/SKILL.md"), skillFile("one"));
    // A shipped skill without a dated version fails the load.
    expect(() => loadLibraryPlugins()).toThrow(/version must be/);
    await fs.writeFile(at("skills/one/SKILL.md"), skillFile("one", "2026.12.02.1"));
    expect(loadLibraryPlugins()[0]!.skills[0]!.version).toBe("2026.12.02.1");
  });

  it("gives the same read back while nothing changed", () => {
    const first = libraryPlugin("sample");
    expect(libraryPlugin("sample")).toBe(first);
    expect(loadLibraryPlugins()[0]).toBe(first);
  });

  it("reads a package written to a moment ago afresh every time", async () => {
    await fs.writeFile(at("skills/one/SKILL.md"), skillFile("one", "2026.12.01.1"));
    const first = libraryPlugin("sample");
    expect(libraryPlugin("sample")).not.toBe(first);
    expect(libraryPlugin("sample")).toEqual(first);
  });
});
