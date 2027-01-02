/**
 * Given a plugin with a workbench, installing on any Agent copies its runnable source and Skill.
 * Given image and audio assets, install and update preserve their bytes without treating them as text.
 * Given an installed copy, updating removes retired source but preserves state, history and user files.
 * Given an installed copy, an update rewrites only the files that changed, and a reinstall of the same
 * version rewrites none.
 * Given a manually owned name or a second plugin with that name, installation refuses before writing Skills.
 * Given a workbench named as Windows reserves (`aux`), a new install refuses before writing Skills,
 * while a copy already installed under that name still updates.
 * Given a symlink parent or an unsafe payload, installation never writes outside the Agent.
 * Given a restored package version, installed metadata reflects the restored source rather than the last install.
 * Given an interrupted installation receipt, retry completes the original plugin's install.
 * Given a workbench-only package, the library loads it and rejects runtime data in the payload.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  agentDir,
  installPlugin,
  listInstalledWorkbenches,
  readLibraryPackage,
  isLibraryPackage,
  assertPluginWorkbenchesInstallable,
} from "../src/index.js";
import type { LibraryPlugin } from "../src/index.js";
import { pluginPackage, skillFile, writeFiles } from "./helpers/plugin-packages.js";
let root: string;
const project = "default_project",
  agent = "custom_support";

/** The support workbench app's sources: its own manifest, a page and the script it loads. */
const SUPPORT_APP = {
  "package.json": JSON.stringify({
    name: "penguin-support-workbench",
    version: "1.0.0",
    type: "module",
    penguin: {
      version: "2026.10.14.1",
      modules: [{ name: "Workbench", provides: { main: "penguin#WorkbenchMain" } }],
    },
  }),
  "ui/index.html": '<!doctype html><script type="module" src="./app.js"></script>\n',
  "ui/app.js": "export {};\n",
};

/** A support plugin as the library reads it: a Skill and the support workbench, declared in its table. */
let supportPlugin: LibraryPlugin;
const plugin = () => structuredClone(supportPlugin);
const base = () => agentDir(root, project, agent);
const dir = () => path.join(base(), "agent_state/workbenches/support");
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-plugin-wb-"));
  const pkg = path.join(root, "penguin-support");
  await writeFiles(pkg, {
    ...pluginPackage(
      { name: "@penguinharness/penguin-support", description: "Support." },
      { skills: ["penguin-support"], workbenches: ["support"] },
    ),
    "skills/penguin-support/SKILL.md": skillFile(
      "penguin-support",
      "2026.10.14.1",
      "Answer from https://penguin.ooo/docs/.\n",
    ),
    ...Object.fromEntries(
      Object.entries(SUPPORT_APP).map(([rel, text]) => [`workbenches/support/${rel}`, text]),
    ),
  });
  supportPlugin = readLibraryPackage(pkg);
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});
it("refuses a new workbench named as Windows reserves, but still updates one already installed under it", async () => {
  const reserved = () => {
    const p = plugin();
    p.workbenches![0]!.name = "aux";
    return p;
  };
  const aux = path.join(base(), "agent_state/workbenches/aux");
  await expect(installPlugin(root, project, agent, reserved())).rejects.toThrow(
    /Windows reserves it/,
  );
  await expect(fs.stat(aux)).rejects.toMatchObject({ code: "ENOENT" });
  await expect(fs.stat(path.join(base(), "agent_state/skills"))).rejects.toMatchObject({
    code: "ENOENT",
  });

  // Installed before the rule, on a disk that allowed the name: the update goes through.
  await fs.mkdir(aux, { recursive: true });
  await fs.writeFile(
    path.join(aux, ".plugin.json"),
    JSON.stringify({ name: "aux", plugin: "penguin-support", version: "2026.10.13.1", files: [] }),
  );
  await installPlugin(root, project, agent, reserved());
  expect(
    (await listInstalledWorkbenches(root, project, agent)).map((w) => [w.name, w.version]),
  ).toEqual([["aux", "2026.10.14.1"]]);
});
it("installs a plugin's runnable workbench and Skill on an ordinary Agent", async () => {
  await installPlugin(root, project, agent, plugin());
  expect(
    (await listInstalledWorkbenches(root, project, agent)).map((w) => [w.name, w.plugin]),
  ).toEqual([["support", "penguin-support"]]);
  for (const [rel, text] of Object.entries(plugin().workbenches![0]!.files)) {
    expect(await fs.readFile(path.join(dir(), rel), "utf8"), rel).toBe(text);
  }
  const [skill] = plugin().skills;
  expect(
    await fs.readFile(path.join(base(), "agent_state/skills", skill!.name, "SKILL.md"), "utf8"),
  ).toBe(skill!.content);
});
it("updates source and removes retired files while keeping state, history and local additions", async () => {
  const original = plugin();
  original.workbenches![0]!.files["old.js"] = "obsolete";
  await installPlugin(root, project, agent, original);
  await fs.writeFile(path.join(dir(), "state.json"), '{"tickets":[{"id":"keep"}]}');
  await fs.writeFile(path.join(dir(), "notes.txt"), "mine");
  const history = path.join(base(), "workbenches-history/support");
  await fs.mkdir(history, { recursive: true });
  await fs.writeFile(path.join(history, "saved"), "old revision");
  const update = plugin();
  update.workbenches![0]!.version = "2026.10.14.2";
  const pkg = JSON.parse(update.workbenches![0]!.files["package.json"]!);
  pkg.penguin.version = "2026.10.14.2";
  update.workbenches![0]!.files["package.json"] = JSON.stringify(pkg);
  update.workbenches![0]!.files["ui/app.js"] = "updated";
  await installPlugin(root, project, agent, update);
  expect(await fs.readFile(path.join(dir(), "ui/app.js"), "utf8")).toBe("updated");
  expect(await fs.readFile(path.join(dir(), "state.json"), "utf8")).toBe(
    '{"tickets":[{"id":"keep"}]}',
  );
  expect(await fs.readFile(path.join(dir(), "notes.txt"), "utf8")).toBe("mine");
  expect(await fs.readFile(path.join(history, "saved"), "utf8")).toBe("old revision");
  await expect(fs.stat(path.join(dir(), "old.js"))).rejects.toMatchObject({ code: "ENOENT" });
  expect((await listInstalledWorkbenches(root, project, agent))[0]?.version).toBe("2026.10.14.2");
});
it("refuses to clear drafts left by an older Kit preview on reinstall", async () => {
  await installPlugin(root, project, agent, plugin());
  const draft = ".harness/kit/data/draft.txt";
  await writeFiles(dir(), { [draft]: "saved" });
  await expect(installPlugin(root, project, agent, plugin())).rejects.toThrow("previous Kit data");
  expect(await fs.readFile(path.join(dir(), draft), "utf8")).toBe("saved");
});

it("rewrites only the source files that changed, and nothing on a reinstall of the same version", async () => {
  await installPlugin(root, project, agent, plugin());
  /** A file's identity on disk: an atomic replace swaps in a new file, so it changes. */
  const identity = async (rel: string) =>
    (await fs.stat(path.join(dir(), rel), { bigint: true })).ino;
  const before = {
    page: await identity("ui/index.html"),
    script: await identity("ui/app.js"),
    receipt: await identity(".plugin.json"),
  };
  await fs.mkdir(path.join(dir(), ".harness"));
  await fs.writeFile(path.join(dir(), ".harness/harness.json"), "{}");

  await installPlugin(root, project, agent, plugin());
  expect(await identity("ui/index.html")).toBe(before.page);
  expect(await identity("ui/app.js")).toBe(before.script);
  expect(await identity(".plugin.json")).toBe(before.receipt);
  // Every install still moves the workbench onto the harness running it.
  await expect(fs.stat(path.join(dir(), ".harness"))).rejects.toMatchObject({ code: "ENOENT" });

  const update = plugin();
  update.workbenches![0]!.version = "2026.10.14.2";
  update.workbenches![0]!.files["ui/app.js"] = "export const updated = true;\n";
  await installPlugin(root, project, agent, update);
  expect(await fs.readFile(path.join(dir(), "ui/app.js"), "utf8")).toBe(
    "export const updated = true;\n",
  );
  expect(await identity("ui/app.js")).not.toBe(before.script);
  expect(await identity("ui/index.html")).toBe(before.page);
  expect(JSON.parse(await fs.readFile(path.join(dir(), ".plugin.json"), "utf8"))).toMatchObject({
    version: "2026.10.14.2",
  });
});
it("restores binary media on a same-version reinstall and retires them on update", async () => {
  const pkg = path.join(root, "penguin-support");
  const image = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]);
  const audio = Buffer.from([0xff, 0xfb, 0x90, 0x64, 0, 0x80]);
  const picture = "ui/art/room.png";
  const music = "ui/music.mp3";
  const source = path.join(pkg, "workbenches/support");
  await writeFiles(source, { [picture]: image, [music]: audio });

  // The earlier installer copied only the text and recorded the current version.
  await installPlugin(root, project, agent, plugin());
  await fs.writeFile(path.join(dir(), "state.json"), '{"score":42}');
  const current = readLibraryPackage(pkg);
  expect(current.workbenches![0]!.files).toEqual(SUPPORT_APP);
  await installPlugin(root, project, agent, current);
  const read = (rel: string) => fs.readFile(path.join(dir(), rel));
  expect(await read(picture)).toEqual(image);
  expect(await read(music)).toEqual(audio);
  const receipt = async () => JSON.parse((await read(".plugin.json")).toString());
  expect((await receipt()).files).toEqual(expect.arrayContaining([picture, music]));
  const inode = async () => (await fs.stat(path.join(dir(), picture), { bigint: true })).ino;
  const before = await inode();
  await installPlugin(root, project, agent, current);
  expect(await inode()).toBe(before);

  const replacement = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xfe]);
  await fs.writeFile(path.join(source, picture), replacement);
  await fs.rm(path.join(source, music));
  await installPlugin(root, project, agent, readLibraryPackage(pkg));
  expect(await read(picture)).toEqual(replacement);
  await expect(read(music)).rejects.toMatchObject({ code: "ENOENT" });
  expect((await receipt()).files).not.toContain(music);
  expect((await read("state.json")).toString()).toBe('{"score":42}');
});

it("rejects unsafe binary paths and collisions with text files before writing anything", async () => {
  for (const file of ["ui/../state.json", "state.json", "ui/.hidden", "ui/app.js"]) {
    const unsafe = plugin();
    unsafe.workbenches![0]!.assets = { [file]: Uint8Array.of(255) };
    await expect(installPlugin(root, project, agent, unsafe)).rejects.toThrow("Invalid workbench");
  }
  await expect(fs.stat(dir())).rejects.toMatchObject({ code: "ENOENT" });
});

it("refuses a manual workbench before installing any Skill", async () => {
  await fs.mkdir(dir(), { recursive: true });
  await fs.writeFile(path.join(dir(), "package.json"), "{}");
  await expect(installPlugin(root, project, agent, plugin())).rejects.toThrow("already exists");
  await expect(fs.stat(path.join(base(), "agent_state/skills"))).rejects.toMatchObject({
    code: "ENOENT",
  });
  const other = plugin();
  other.name = "other";
  await expect(
    assertPluginWorkbenchesInstallable(root, project, "empty", [plugin(), other]),
  ).rejects.toThrow("already exists");
});
it("refuses redirected source directories and runtime data without changing files", async () => {
  await installPlugin(root, project, agent, plugin());
  const outside = path.join(root, "outside");
  await fs.mkdir(outside);
  await fs.rm(path.join(dir(), "ui"), { recursive: true });
  await fs.symlink(outside, path.join(dir(), "ui"), "dir");
  await expect(installPlugin(root, project, agent, plugin())).rejects.toThrow("symlink");
  expect(await fs.readdir(outside)).toEqual([]);
  const unsafe = plugin();
  unsafe.workbenches![0]!.files["state.json"] = "{}";
  await expect(installPlugin(root, project, "empty", unsafe)).rejects.toThrow("Invalid workbench");
});
it("retries an interrupted install owned by the same plugin", async () => {
  await fs.mkdir(dir(), { recursive: true });
  await fs.writeFile(
    path.join(dir(), ".plugin.json"),
    JSON.stringify({
      name: "support",
      plugin: "penguin-support",
      version: "",
      files: ["ui/app.js"],
    }),
  );
  await installPlugin(root, project, agent, plugin());
  expect((await listInstalledWorkbenches(root, project, agent))[0]?.version).toBe(
    plugin().workbenches![0]!.version,
  );
});
it("loads workbench-only packages and leaves unsafe payloads out of the library", async () => {
  const pkg = path.join(root, "package");
  const wb = path.join(pkg, "workbenches/support");
  await writeFiles(pkg, pluginPackage({ name: "example-workbench" }, { workbenches: ["support"] }));
  for (const [rel, text] of Object.entries(plugin().workbenches![0]!.files)) {
    await fs.mkdir(path.dirname(path.join(wb, rel)), { recursive: true });
    await fs.writeFile(path.join(wb, rel), text);
  }
  expect(isLibraryPackage(pkg)).toBe(true);
  expect(readLibraryPackage(pkg)?.workbenches?.[0]?.name).toBe("support");
  await fs.writeFile(path.join(wb, "state.json"), "{}");
  expect(readLibraryPackage(pkg)?.workbenches ?? []).toEqual([]);
});

it("reports a restored source version for plugin update checks", async () => {
  await installPlugin(root, project, agent, plugin());
  const file = path.join(dir(), "package.json");
  const pkg = JSON.parse(await fs.readFile(file, "utf8"));
  pkg.penguin.version = "2026.10.01.1";
  await fs.writeFile(file, JSON.stringify(pkg));
  expect((await listInstalledWorkbenches(root, project, agent))[0]?.version).toBe("2026.10.01.1");
});

it("skips dot-prefixed staging directories left behind by a removal", async () => {
  await installPlugin(root, project, agent, plugin());
  const staged = path.join(path.dirname(dir()), ".support.penguin-tmp-removing-1");
  await fs.rename(dir(), staged);
  expect(await listInstalledWorkbenches(root, project, agent)).toEqual([]);
});

it("reads card.onboarding when it names a shipped workbench and drops unknown ones", async () => {
  const okPkg = path.join(root, "multi-wb");
  await writeFiles(okPkg, {
    ...pluginPackage(
      { name: "@penguinharness/multi-wb", description: "Two workbenches." },
      { card: { onboarding: "setup-b" }, workbenches: ["setup-a", "setup-b"] },
    ),
    ...Object.fromEntries(
      Object.entries(SUPPORT_APP).map(([rel, text]) => [`workbenches/setup-a/${rel}`, text]),
    ),
    ...Object.fromEntries(
      Object.entries(SUPPORT_APP).map(([rel, text]) => [`workbenches/setup-b/${rel}`, text]),
    ),
  });
  expect(readLibraryPackage(okPkg).onboarding).toBe("setup-b");

  const badPkg = path.join(root, "bad-onboarding");
  await writeFiles(badPkg, {
    ...pluginPackage(
      { name: "@penguinharness/bad-onboarding", description: "Bad onboarding." },
      { card: { onboarding: "nope" }, workbenches: ["setup-a"] },
    ),
    ...Object.fromEntries(
      Object.entries(SUPPORT_APP).map(([rel, text]) => [`workbenches/setup-a/${rel}`, text]),
    ),
  });
  expect(readLibraryPackage(badPkg).onboarding).toBeUndefined();
});
