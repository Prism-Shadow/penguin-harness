/**
 * The library's files are the truth whatever it keeps of an earlier read (library-reader.ts,
 * dir-stamp.ts): on a fixture library a temp host package carries (usePushedPluginLibrary), every
 * read after a change on disk lists what the files say now.
 *
 * - Given a listed plugin, when a SKILL.md is rewritten in place to the same length, the next
 *   read lists the new description.
 * - The same on a disk that takes `Skills/` for `skills/`, when the declaration spells it
 *   differently.
 * - When a file is added beside a skill's SKILL.md, the next read carries it; when it is removed,
 *   the next read no longer does.
 * - When the plugin's icon is replaced, the next read carries the new image.
 * - When the host stops naming the package, the next read no longer lists it.
 * - A plugin that would not read is not remembered as broken: once its file is fixed, the next
 *   read lists it.
 * - Reading twice with nothing changed gives the same read back, without reading the files again.
 * - A package written to a moment ago is read afresh every time: a second write in the same
 *   clock tick could leave its times as they were.
 * - Files the read takes nothing from (a package's sources, bundled data) are not looked at.
 *
 * And for a page that opens (currentLibraryPlugins):
 *
 * - An edit is listed at once, and the event loop turns between two steps of a check.
 * - Asks that come while the files are being checked share one further check, which lists an edit
 *   made before they came.
 * - When a check fails because the host's package.json cannot be read for a moment, those who asked
 *   meanwhile get the failure and everyone after them the library.
 * - Whichever file call of an installed package's reading fails once, as when the server is out of
 *   file handles, the next ask lists the package whole.
 * - For a caller that a recent check will do, the files are not checked again, but a package
 *   put in place of another is listed at once.
 * - A library that would not read is read again on the next ask.
 */
import nodeFs from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  currentLibraryPlugins,
  libraryPlugin,
  loadLibraryPlugins,
  useInstalledPluginPrefix,
  usePushedPluginLibrary,
} from "../src/index.js";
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
  vi.restoreAllMocks();
  useInstalledPluginPrefix(null);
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

  it("lists an edit in a directory the declaration spells in another case", async ({ skip }) => {
    if (!nodeFs.existsSync(at("SKILLS"))) skip("this disk tells letter case apart");
    await fs.rename(at("skills"), at("Skills"));
    await settle(root);
    expect(skill().description).toBe("Do one.");
    const text = await fs.readFile(at("skills/one/SKILL.md"), "utf8");
    await fs.writeFile(at("skills/one/SKILL.md"), text.replace("Do one.", "Go one."));
    expect(skill().description).toBe("Go one.");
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

  it("looks at none of the files the read takes nothing from", async () => {
    await fs.mkdir(at("seeds/case-1"), { recursive: true });
    await fs.writeFile(at("seeds/case-1/data.json"), "{}");
    await settle(root);
    const first = libraryPlugin("sample");
    const stat = vi.spyOn(nodeFs, "statSync");
    expect(libraryPlugin("sample")).toBe(first);
    // From the package's name on: how a temp directory's path is spelled in front of it depends on
    // who resolved it (Windows has a short and a long name for the same directory).
    const own = path.join("@penguinharness", "sample") + path.sep;
    const seen = stat.mock.calls.map(([file]) => String(file).split(own)[1]);
    expect(seen).toContain(path.join("skills", "one", "SKILL.md"));
    expect(seen).toContain("seeds");
    expect(seen.filter((file) => file?.startsWith(`seeds${path.sep}`))).toEqual([]);
  });
});

describe("the library for a page that opens", () => {
  /** How often the skill's file is stat'ed while `run` runs: once per check. */
  const checks = async (run: () => Promise<unknown>): Promise<number> => {
    const stat = vi.spyOn(nodeFs, "statSync");
    await run();
    const file = path.join("skills", "one", "SKILL.md");
    const n = stat.mock.calls.filter(([f]) => String(f).endsWith(file)).length;
    stat.mockRestore();
    return n;
  };

  it("checks the files once for a page whose second caller takes a recent check", async () => {
    const plugins = loadLibraryPlugins();
    const page = async () => {
      const [a, b] = await Promise.all([
        currentLibraryPlugins(),
        currentLibraryPlugins({ recent: true }),
      ]);
      expect(a).toEqual(plugins);
      expect(b).toBe(a);
      expect(await currentLibraryPlugins({ recent: true })).toBe(a);
    };
    expect(await checks(page)).toBe(1);
    expect(await checks(currentLibraryPlugins)).toBe(1);
    const later = performance.now() + 2_001;
    vi.spyOn(performance, "now").mockImplementation(() => later);
    expect(await checks(() => currentLibraryPlugins({ recent: true }))).toBe(1);
  });

  it("lets the event loop turn between two steps of a check", async () => {
    loadLibraryPlugins();
    let ms = 0;
    vi.spyOn(performance, "now").mockImplementation(() => (ms += 1));
    let turns = 0;
    let done = false;
    const count = (): void => {
      if (done) return;
      turns += 1;
      setImmediate(count);
    };
    setImmediate(count);
    await currentLibraryPlugins();
    done = true;
    expect(turns).toBeGreaterThan(1);
  });

  it("answers all who ask during a check with one more, begun after them", async () => {
    await currentLibraryPlugins();
    let late: Promise<Array<Awaited<ReturnType<typeof currentLibraryPlugins>>>>;
    const early = currentLibraryPlugins();
    const file = at("skills/one/SKILL.md");
    nodeFs.writeFileSync(file, nodeFs.readFileSync(file, "utf8").replace("Do one.", "Go one."));
    // Of an edited package: the kept stamp no longer holds, then the stamp of the new reading.
    const ran = await checks(async () => {
      late = Promise.all(Array.from({ length: 9 }, () => currentLibraryPlugins()));
      await Promise.all([early, late]);
    });
    for (const plugins of await late!) expect(plugins[0]!.skills[0]!.description).toBe("Go one.");
    expect(ran).toBeLessThanOrEqual(4);
  });

  it("is there again after a check that failed while others waited", async () => {
    const host = path.join(root, "package.json");
    const text = nodeFs.readFileSync(host, "utf8");
    const early = currentLibraryPlugins();
    const waiting = [currentLibraryPlugins(), currentLibraryPlugins()];
    nodeFs.writeFileSync(host, text.slice(0, 20));
    const answers = await Promise.allSettled([early, ...waiting]);
    expect(answers.slice(1).map(({ status }) => status)).toEqual(["rejected", "rejected"]);
    await expect(currentLibraryPlugins()).rejects.toThrow();
    nodeFs.writeFileSync(host, text);
    for (let i = 0; i < 2; i++) {
      expect((await currentLibraryPlugins()).map(({ name }) => name)).toEqual(["sample"]);
    }
  });

  it("lists an installed package whole again after any one file call of its reading failed", async () => {
    const prefix = path.join(root, "prefix");
    await libraryHost(prefix, {
      "@acme/notes": {
        ...pluginPackage(
          { name: "@acme/notes", version: "1.0.0", description: "Notes." },
          {
            card: { shortDescription: "Notes.", icon: "icon.svg" },
            skills: ["notes"],
            hooks: { version: "2026.12.01.1", stop: [{ command: "run" }] },
            workbenches: ["board"],
            other: { "PluginLibraryModule.docs": [{ id: "notes.docs", path: "docs" }] },
          },
        ),
        "icon.svg": ICON("#222222"),
        "skills/notes/SKILL.md": skillFile("notes", "2026.12.01.1"),
        "hooks/run.mjs": "export {};\n",
        "docs/notes.md": "# Notes\n",
        "workbenches/board/package.json": JSON.stringify({
          penguin: { version: "2026.12.01.1", modules: ["board"] },
        }),
      },
    });
    await settle(prefix);
    useInstalledPluginPrefix(prefix);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const whole = await currentLibraryPlugins();
    const notes = whole.find(({ name }) => name === "notes")!;
    expect([notes.icon, notes.docsDir, notes.hooks, notes.workbenches?.[0]]).not.toContain(
      undefined,
    );

    const installed = path.join(prefix, "node_modules", "@acme", "notes");
    let seconds = 0;
    /** Dates the package anew, so the next ask reads its files again. */
    const redate = () => {
      const then = new Date(Date.now() - 7_200_000 + ++seconds * 1000);
      nodeFs.utimesSync(path.join(installed, "package.json"), then, then);
    };
    let calls = 0;
    let failing = -1;
    const failed = new Set<string>();
    for (const name of ["readFileSync", "readdirSync", "statSync", "lstatSync"] as const) {
      const real = nodeFs[name] as (...args: unknown[]) => unknown;
      vi.spyOn(nodeFs, name).mockImplementation(((...args: unknown[]) => {
        if (String(args[0]).startsWith(installed) && calls++ === failing) {
          const file = path.relative(installed, String(args[0])).replaceAll(path.sep, "/");
          failed.add(`${name} ${file}`);
          throw Object.assign(new Error("EMFILE: too many open files"), {
            code: "EMFILE",
            syscall: "open",
          });
        }
        return real(...args);
      }) as never);
    }
    redate();
    expect(await currentLibraryPlugins()).toEqual(whole);
    const total = calls;
    for (let i = 0; i < total; i++) {
      redate();
      [calls, failing] = [0, i];
      await currentLibraryPlugins().catch(() => {});
      failing = -1;
      expect(await currentLibraryPlugins(), [...failed].at(-1)).toEqual(whole);
    }
    expect([...failed]).toEqual(
      expect.arrayContaining([
        "readFileSync package.json",
        "readFileSync ifaces.json",
        "readFileSync skills/notes/SKILL.md",
        "lstatSync icon.svg",
        "lstatSync docs",
        "lstatSync hooks",
        "readFileSync workbenches/board/package.json",
      ]),
    );
  }, 30_000);

  it("lists a package put in place of another at once", async () => {
    const recent = { recent: true };
    expect((await currentLibraryPlugins(recent))[0]!.version).toBe("1.0.0");
    const file = at("package.json");
    const manifest = JSON.parse(await fs.readFile(file, "utf8")) as Record<string, unknown>;
    await fs.writeFile(file, JSON.stringify({ ...manifest, version: "1.0.1" }));
    expect((await currentLibraryPlugins(recent))[0]!.version).toBe("1.0.1");
  });

  it("lists an edit deep in a package at once", async () => {
    expect((await currentLibraryPlugins())[0]!.skills[0]!.description).toBe("Do one.");
    const file = at("skills/one/SKILL.md");
    await fs.writeFile(file, (await fs.readFile(file, "utf8")).replace("Do one.", "Go one."));
    expect((await currentLibraryPlugins())[0]!.skills[0]!.description).toBe("Go one.");
  });

  it("reads a library that would not read again on the next ask", async () => {
    const file = at("skills/one/SKILL.md");
    const good = await fs.readFile(file, "utf8");
    await fs.writeFile(file, skillFile("one"));
    await expect(currentLibraryPlugins()).rejects.toThrow(/version must be/);
    await fs.writeFile(file, good);
    const plugins = await currentLibraryPlugins({ recent: true });
    expect(plugins.map((p) => p.name)).toEqual(["sample"]);
  });
});
