/**
 * What an Agent has installed, read again only when a package's files changed
 * (src/state/installed-reads.ts) — so an edit by hand, an install and an uninstall show on the
 * next list, with nothing to tell the server they happened.
 *
 * Given an Agent with a Skill, a hook package and a workbench nobody wrote to lately:
 * - listing again with nothing changed reads no file.
 * - a SKILL.md, a hooks.json or an install receipt rewritten in place to the same length is
 *   listed as it now is.
 * - an MCP server added to the Agent's settings file by hand is listed, and one a caller changed
 *   in its answer is not.
 * - an icon added, replaced or removed shows.
 * - a Skill added, removed, or put in place of another shows.
 * - what is changed deeper in a Skill, which no list shows, does not make it read again.
 * - a Skill written to a moment ago is read every time.
 * - an ask that comes after an edit lists the edit, even while an earlier ask is being checked;
 *   the asks made in that time share one check.
 * - another Agent's Skill of the same name is its own.
 * - a caller that changes what it was given changes nobody else's list.
 * - a pipe named SKILL.md is no Skill, and nothing waits on it.
 * - an edit shows also in a directory that may be entered but not listed.
 * - a Skill, a hook package and an icon that would not read once, the server being out of file
 *   handles, are listed again by the next ask; so is an icon that could not even be looked at.
 */
import { execFileSync } from "node:child_process";
import nodeFs from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  hooksDir,
  listInstalledHooks,
  listInstalledMcpServers,
  listInstalledSkills,
  listInstalledWorkbenches,
  skillsDir,
  systemConfigPath,
  workbenchesDir,
} from "../src/state/index.js";

const PROJECT = "project";
const AGENT = "agent";
let root: string;

const skills = (agent = AGENT) => listInstalledSkills(root, PROJECT, agent);
const hooks = () => listInstalledHooks(root, PROJECT, AGENT);
const workbenches = () => listInstalledWorkbenches(root, PROJECT, AGENT);
const skillDir = (name: string, agent = AGENT) => path.join(skillsDir(root, PROJECT, agent), name);

async function write(file: string, text: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, text);
}

const skillText = (description: string) =>
  `---\nname: one\ndescription: ${description}\nversion: 2026.09.01.1\n---\n\nBody.\n`;
const addSkill = (name: string, description: string, agent = AGENT) =>
  write(path.join(skillDir(name, agent), "SKILL.md"), skillText(description));
const svg = (d: string) => `<svg viewBox="0 0 24 24"><path d="${d}"/></svg>`;

/** Dates everything under `dir` well into the past: only a directory at rest is kept. */
async function settle(dir: string): Promise<void> {
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) await settle(path.join(dir, entry.name));
    else await fs.utimes(path.join(dir, entry.name), 1_700_000_000, 1_700_000_000);
  }
  await fs.utimes(dir, 1_700_000_000, 1_700_000_000);
}

/** How many files `run` reads. */
async function filesRead(run: () => Promise<unknown>): Promise<number> {
  const read = vi.spyOn(nodeFs, "readFileSync");
  await run();
  const n = read.mock.calls.length;
  read.mockRestore();
  return n;
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-installed-"));
  await addSkill("one", "Do one.");
  await write(path.join(skillDir("one"), "icon.svg"), svg("M4 4h16"));
  await write(path.join(skillDir("one"), "reference/deep.md"), "Deep.");
  await write(
    path.join(hooksDir(root, PROJECT, AGENT), "goal", "hooks.json"),
    JSON.stringify({ name: "goal", description: "Goal A", stop: [{ command: "stop.mjs" }] }),
  );
  const bench = path.join(workbenchesDir(root, PROJECT, AGENT), "slides");
  await write(
    path.join(bench, ".plugin.json"),
    JSON.stringify({ plugin: "slides", version: "2026.09.01.1", files: [] }),
  );
  await write(
    path.join(bench, "package.json"),
    JSON.stringify({ penguin: { version: "2026.09.01.1" } }),
  );
  await settle(root);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(root, { recursive: true, force: true });
});

describe("what an Agent has installed, after its files change", () => {
  it("reads no file again while nothing changed", async () => {
    const all = () => Promise.all([skills(), hooks(), workbenches()]);
    const first = await all();
    expect(first.map((list) => list.map(({ name }) => name))).toEqual([
      ["one"],
      ["goal"],
      ["slides"],
    ]);
    expect(await filesRead(all)).toBe(0);
    expect(await all()).toEqual(first);
  });

  it("lists a file rewritten in place to the same length", async () => {
    await Promise.all([skills(), hooks(), workbenches()]);
    await addSkill("one", "Go one.");
    const manifest = path.join(hooksDir(root, PROJECT, AGENT), "goal", "hooks.json");
    await fs.writeFile(manifest, (await fs.readFile(manifest, "utf8")).replace("Goal A", "Goal B"));
    const pkg = path.join(workbenchesDir(root, PROJECT, AGENT), "slides", "package.json");
    await fs.writeFile(pkg, (await fs.readFile(pkg, "utf8")).replace("09.01.1", "09.02.1"));
    expect((await skills())[0]!.description).toBe("Go one.");
    expect((await hooks())[0]!.description).toBe("Goal B");
    expect((await workbenches())[0]!.version).toBe("2026.09.02.1");
  });

  it("lists again what would not read while the server was out of file handles", async () => {
    const real = nodeFs.readFileSync;
    /** Fails every read of a file of this name, as a process without a free handle does. */
    const outOfHandlesFor = (name: string) =>
      vi.spyOn(nodeFs, "readFileSync").mockImplementation(((file: string, options: "utf8") => {
        if (path.basename(file) !== name) return real(file, options);
        throw Object.assign(new Error("EMFILE: too many open files"), {
          code: "EMFILE",
          syscall: "open",
        });
      }) as typeof real);
    const all = async () => {
      const [skill] = await skills();
      const [hook] = await hooks();
      return [skill?.name, skill?.icon?.format, hook?.name];
    };
    for (const [name, meanwhile] of [
      ["SKILL.md", [undefined, undefined, "goal"]],
      ["hooks.json", ["one", "svg", undefined]],
      ["icon.svg", ["one", undefined, "goal"]],
    ] as const) {
      // Written again and at rest: nothing kept from before stands in for it.
      const file =
        name === "hooks.json"
          ? path.join(hooksDir(root, PROJECT, AGENT), "goal", name)
          : path.join(skillDir("one"), name);
      await fs.appendFile(file, " ");
      await settle(root);
      const failing = outOfHandlesFor(name);
      expect(await all(), name).toEqual(meanwhile);
      expect(await all(), name).toEqual(meanwhile);
      failing.mockRestore();
      expect(await all(), name).toEqual(["one", "svg", "goal"]);
    }
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "lists an edit in a directory that may be entered but not listed",
    async () => {
      await fs.chmod(skillDir("one"), 0o311);
      try {
        const [before] = await skills();
        expect(await skills()).toEqual([before]);
        const file = path.join(skillDir("one"), "SKILL.md");
        const text = await fs.readFile(file, "utf8");
        await fs.writeFile(file, text.replace(before!.description, "Changed by hand."));
        expect((await skills())[0]?.description).toBe("Changed by hand.");
      } finally {
        await fs.chmod(skillDir("one"), 0o755);
      }
    },
  );

  it("shows an icon again whose file could not be looked at once", async () => {
    await fs.appendFile(path.join(skillDir("one"), "icon.svg"), " ");
    await settle(root);
    const real = nodeFs.lstatSync;
    const failing = vi.spyOn(nodeFs, "lstatSync").mockImplementation(((file: string) => {
      if (path.basename(file) !== "icon.svg") return real(file);
      throw Object.assign(new Error("EIO: i/o error"), { code: "EIO", syscall: "lstat" });
    }) as typeof real);
    expect((await skills())[0]?.icon).toBeUndefined();
    failing.mockRestore();
    expect((await skills())[0]?.icon?.format).toBe("svg");
  });

  it("lists the MCP servers its settings file names now", async () => {
    const file = systemConfigPath(root, PROJECT, AGENT);
    const servers = async () => {
      const listed = await listInstalledMcpServers(root, PROJECT, AGENT);
      return listed.map(({ entry }) => entry);
    };
    const entry = (name: string) => `    - {name: ${name}, config: {command: run}}\n`;
    await write(file, `tools:\n  mcpServers:\n${entry("first")}`);
    await settle(root);
    const [first] = await servers();
    first!.config.command = "changed by a caller";
    expect(await filesRead(servers)).toBe(0);
    expect(await servers()).toEqual([{ name: "first", config: { command: "run" } }]);
    await fs.appendFile(file, entry("second"));
    expect((await servers()).map(({ name }) => name)).toEqual(["first", "second"]);
  });

  it("shows an icon replaced, removed and added", async () => {
    const icon = path.join(skillDir("one"), "icon.svg");
    const shown = async () => {
      const bytes = (await skills())[0]!.icon?.bytes;
      return bytes === undefined ? null : new TextDecoder().decode(bytes);
    };
    expect(await shown()).toBe(svg("M4 4h16"));
    await fs.writeFile(icon, svg("M4 5h16"));
    expect(await shown()).toBe(svg("M4 5h16"));
    await fs.rm(icon);
    await settle(root);
    expect(await shown()).toBeNull();
    await fs.writeFile(icon, svg("M4 6h16"));
    expect(await shown()).toBe(svg("M4 6h16"));
  });

  it("shows a Skill added, removed, and put in place of another", async () => {
    await skills();
    await addSkill("two", "Do two.");
    expect((await skills()).map(({ name }) => name)).toEqual(["one", "two"]);
    await settle(root);
    await skills();
    await fs.rm(skillDir("one"), { recursive: true });
    await fs.rename(skillDir("two"), skillDir("one"));
    expect((await skills()).map(({ name, description }) => [name, description])).toEqual([
      ["one", "Do two."],
    ]);
  });

  it("does not read a Skill again for what no list shows of it", async () => {
    await skills();
    await fs.writeFile(path.join(skillDir("one"), "reference/deep.md"), "Deeper.");
    expect(await filesRead(skills)).toBe(0);
  });

  it("reads a Skill written to a moment ago every time", async () => {
    await addSkill("one", "Go one.");
    await skills();
    expect(await filesRead(skills)).toBeGreaterThan(0);
  });

  it("lists an edit made while an earlier ask is being checked, in one check for all who ask then", async () => {
    await skills();
    // One step per turn of the event loop, so the first check is still under way at the edit.
    let ms = 0;
    vi.spyOn(performance, "now").mockImplementation(() => (ms += 10));
    let done = false;
    const early = skills().then((list) => {
      done = true;
      return list;
    });
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    nodeFs.writeFileSync(path.join(skillDir("one"), "SKILL.md"), skillText("Go one."));
    expect(done).toBe(false);
    const listed = vi.spyOn(nodeFs, "readdirSync");
    const late = await Promise.all([skills(), skills(), skills()]);
    for (const list of late) expect(list[0]!.description).toBe("Go one.");
    const base = skillsDir(root, PROJECT, AGENT);
    expect(listed.mock.calls.filter(([dir]) => dir === base).length).toBe(1);
    await early;
  });

  it("keeps two Agents' Skills of one name apart", async () => {
    await addSkill("one", "The other's.", "other");
    await settle(root);
    for (let i = 0; i < 2; i++) {
      expect((await skills())[0]!.description).toBe("Do one.");
      expect((await skills("other"))[0]!.description).toBe("The other's.");
    }
  });

  it("gives every caller an item of its own", async () => {
    const mine = await skills();
    mine[0]!.description = "Changed by a caller.";
    mine.pop();
    expect((await skills())[0]!.description).toBe("Do one.");
  });

  it.skipIf(process.platform === "win32")("does not wait on a pipe named SKILL.md", async () => {
    await fs.mkdir(skillDir("pipe"));
    execFileSync("mkfifo", [path.join(skillDir("pipe"), "SKILL.md")]);
    expect((await skills()).map(({ name }) => name)).toEqual(["one"]);
  });
});
