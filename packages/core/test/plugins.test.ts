/**
 * Core's plugin library reader, on fixture libraries: a package's npm fields, the contributions its
 * generated table declares (ifaces.json), and the files they name. The shipped library itself is
 * the server's suite (its package is the library's host); see packages/server/test/plugin-library.test.ts.
 *
 * Shipped packages, on a fixture library a temp host package carries (usePushedPluginLibrary):
 * - A plugin's version is its npm version; each skill keeps its own dated version through the
 *   loader's stamp; the hook package's manifest carries the contribution's version and commands,
 *   the npm description and the card's Chinese one.
 * - Only what is declared is read: a skill directory nothing names, a `hooks/` without a hooks
 *   contribution, and the contributions of a module the default export does not list install
 *   nothing — and for a shipped package each is a fault.
 * - A shipped skill without a dated version, a shipped package that was never built (no
 *   ifaces.json), and any other warning-level fault (a card field of the wrong type, an MCP server
 *   the resolver refuses) fail the load naming the package, rather than a smaller library.
 *
 * What the operator installed on the server, on a fixture prefix (useInstalledPluginPrefix):
 * - A package of Skills the prefix depends on joins the library as installed, under its name
 *   without the scope, and is never preinstalled nor installed on every new Agent, whatever its
 *   card says.
 * - A package of server modules alone (a card and a code entry), a name the build ships, a
 *   package whose table contributes nothing, and what npm installed beside the prefix's own
 *   packages stay out.
 * - A package still written with the retired `penguin` block, and no ifaces.json, stays out with
 *   one warning saying so; one whose table will not read stays out with a warning; neither stops
 *   the library from loading.
 * - Missing is missing: a package with only a name, a version and a skill lists it with no
 *   description, no category (Other), no icon and no quick start, and nothing is warned.
 * - What a shipped package fails on, an installed one lists through, with the field missing and
 *   one warning: a malformed card field, a quick start naming skills it does not ship, a hook
 *   package without a dated version (the skills still list), a skill without a version
 *   (unversioned, never flagged behind), an unsafe, oversized or mislabelled icon, a skill entry
 *   whose name is not a skill name or not its directory's, a binary file in a skill (left out; the
 *   text beside it installs byte for byte). A clean icon is kept in its own format, SVG or a raster
 *   image, and every skill of the package wears it.
 * - A card's full-colour icon (`colorIcon`) is read beside its mark (`icon`), SVG or raster, never
 *   tinted, and no skill wears it; a monochrome, missing or mislabelled one is dropped with one
 *   warning, the mark kept.
 * - A package of MCP servers alone is a library plugin: it lists its servers, each with every
 *   vault key its config references — declared ones with their labels first — and whether it
 *   offers OAuth sign-in. A server the resolver refuses, a bad or repeated name and a setup key
 *   nothing references are dropped, one warning each.
 * - readLibraryPackage reads a local directory the way the library will, refusing one without a
 *   release version, or one never built.
 *
 * Reading, on a fixture library a temp host package carries (usePushedPluginLibrary):
 * - A plugin whose card sets `preinstall: false` stays in the library and out of the preinstalled
 *   set.
 * - A plugin whose card sets `defaultInstall: true` is in the set every new Agent gets; one without
 *   it is not, and a card value that is not a boolean fails a shipped package's load.
 * - A plugin is found by its name, a skill by its own name together with the plugin that ships
 *   it; an unknown or illegal name finds nothing.
 * - A hook package lists the manifest it installs, its points as declared, and every hooks/ file.
 *
 * What kind a package is (libraryParts), by its table: a content package carries Skills, hooks,
 * MCP servers or workbenches and no server modules; a package whose table lists modules is a
 * server module only with a code entry; a card alone is neither; an unbuilt package is neither.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { deflateSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parse as parseYaml } from "yaml";
import {
  comparePluginVersions,
  groupPlugins,
  libraryParts,
  libraryPlugin,
  libraryPluginPackage,
  libraryPluginReadme,
  librarySkill,
  loadDefaultInstallPlugins,
  loadLibraryPlugins,
  loadPluginGroups,
  loadPreinstalledPlugins,
  parseSkillFrontmatter,
  readLibraryPackage,
  readPluginIcon,
  useInstalledPluginPrefix,
  usePreinstallExclusions,
  usePushedPluginLibrary,
  workspacePluginRoot,
  type LibraryPlugin,
} from "../src/index.js";
import { formatFrontmatter } from "@prismshadow/skills";
import {
  libraryHost,
  pluginPackage,
  pluginTable,
  skillFile,
  writeFiles,
  type PluginContent,
} from "./helpers/plugin-packages.js";

/** Minimal LibraryPlugin for groupPlugins unit tests. */
const fakePlugin = (name: string, category?: string): LibraryPlugin => ({
  name,
  packageName: `@penguinharness/${name}`,
  description: `Do ${name}.`,
  version: "0.2.13",
  preinstall: true,
  defaultInstall: false,
  skills: [],
  mcpServers: [],
  modules: false,
  ...(category !== undefined ? { category } : {}),
});

describe("comparePluginVersions", () => {
  it("orders by date, then by sequence number numerically; non-versions sort before every version", () => {
    expect(comparePluginVersions("2026.08.29.1", "2026.08.29.1")).toBe(0);
    expect(comparePluginVersions("2026.08.29.2", "2026.08.29.10")).toBeLessThan(0);
    expect(comparePluginVersions("2026.09.01.1", "2026.08.29.9")).toBeGreaterThan(0);
    expect(comparePluginVersions("", "2026.08.29.1")).toBeLessThan(0);
    expect(comparePluginVersions("7", "2026.08.29.1")).toBeLessThan(0);
    expect(comparePluginVersions("", "")).toBe(0);
  });

  it("reads the legacy spelling as the same version a copy installed earlier carries", () => {
    expect(comparePluginVersions("2026-08-29.1", "2026.08.29.1")).toBe(0);
    expect(comparePluginVersions("2026.09.10.2", "2026.09.10.1")).toBeGreaterThan(0);
    expect(comparePluginVersions("2026.09.10.1", "2026-09-09.9")).toBeGreaterThan(0);
    expect(comparePluginVersions("2026-09-09.9", "2026.09.09.10")).toBeLessThan(0);
  });
});

describe("groupPlugins", () => {
  it("groups by category in manifest order, members sorted, empty categories omitted, unknown ones in Other", () => {
    const groups = groupPlugins([
      fakePlugin("b", "ai-app-development"),
      fakePlugin("a", "ai-app-development"),
      fakePlugin("z"),
      fakePlugin("y", "made-up"),
      fakePlugin("h", "office-productivity"),
    ]);
    expect(groups.map((g) => [g.id, g.plugins.map((p) => p.name)])).toEqual([
      ["office-productivity", ["h"]],
      ["ai-app-development", ["a", "b"]],
      ["other", ["y", "z"]],
    ]);
    expect(groups[2]).toMatchObject({ title: "Other", titleZh: "其他" });
  });

  it("lists Learning & Life as a category of its own, after the app-building ones and before the sandbox backends", () => {
    const groups = groupPlugins([
      fakePlugin("sandbox-demo", "sandbox"),
      fakePlugin("flashcards", "learning-life"),
      fakePlugin("tooling", "ai-app-development"),
    ]);
    expect(groups.map((g) => [g.id, g.plugins.map((p) => p.name)])).toEqual([
      ["ai-app-development", ["tooling"]],
      ["learning-life", ["flashcards"]],
      ["sandbox", ["sandbox-demo"]],
    ]);
    expect(groups[1]).toMatchObject({ title: "Learning & Life", titleZh: "学习与生活" });
  });
});

describe("lookups", () => {
  it("readPluginIcon reads a declared PNG by its bytes and an SVG by its markup, and refuses the rest", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-icon-"));
    try {
      // A PNG-shaped fixture: the signature, then IHDR, IDAT and IEND chunks — enough
      // framing for the reader's format sniff, which reads the first bytes, not the
      // file's whole structure.
      const png = validPngBytes();
      await write(dir, {
        "icon.png": png,
        "icon.svg": '<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>',
        "note.txt": "hello",
      });
      // A declared .png: the bytes themselves, format from the signature.
      const pngIcon = readPluginIcon(dir, "icon.png");
      expect(pngIcon.warnings).toEqual([]);
      expect(pngIcon.icon).toEqual({ format: "png", bytes: png, tint: false });
      // A declared .svg: the markup from its root on, format from the bytes.
      const svgIcon = readPluginIcon(dir, "icon.svg");
      expect(svgIcon.warnings).toEqual([]);
      expect(svgIcon.icon?.format).toBe("svg");
      expect(svgIcon.icon?.tint).toBe(false);
      expect(new TextDecoder().decode(svgIcon.icon!.bytes)).toBe(
        '<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>',
      );
      // A declared file that is not an icon extension at all: refused, with the reason.
      const bad = readPluginIcon(dir, "note.txt");
      expect(bad.icon).toBeUndefined();
      expect(bad.warnings.join(" ")).toMatch(
        /is not a \.svg, \.png, \.jpg, \.jpeg, \.webp, \.gif or \.avif file/,
      );
      // A declared .png whose bytes are not a PNG: refused, with the reason.
      await write(dir, { "fake.png": Uint8Array.from([0x00, 0x01, 0x02]) });
      const fake = readPluginIcon(dir, "fake.png");
      expect(fake.icon).toBeUndefined();
      expect(fake.warnings.join(" ")).toMatch(/its bytes are no image format an icon may be/);
      // A signature and nothing else: the eight bytes are a PNG to the sniffer, but no icon
      // a renderer could decode — refused as one whose bytes and name disagree with nothing.
      await write(dir, { "cut.png": png.subarray(0, 8) });
      const cut = readPluginIcon(dir, "cut.png");
      expect(cut.warnings).toEqual([]);
      expect(cut.icon).toEqual({ format: "png", bytes: png.subarray(0, 8), tint: false });
      // A signature and an IHDR but no IEND: also accepted — the sniffer reads the first
      // bytes, not the file's whole structure.
      const noEnd = png.subarray(0, 8 + 12 + 13);
      await write(dir, { "head.png": noEnd });
      const head = readPluginIcon(dir, "head.png");
      expect(head.warnings).toEqual([]);
      expect(head.icon?.format).toBe("png");
      // Nothing declared: the first of the reader's own file names that reads clean — here
      // the root icon.svg this fixture wrote.
      const fallback = readPluginIcon(dir, undefined);
      expect(fallback.warnings).toEqual([]);
      expect(fallback.icon?.format).toBe("svg");
      expect(new TextDecoder().decode(fallback.icon!.bytes)).toBe(
        '<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>',
      );
      // With the SVG gone the PNG beside it is the default; with neither, silent none.
      await fs.rm(path.join(dir, "icon.svg"));
      expect(readPluginIcon(dir, undefined).icon?.format).toBe("png");
      await fs.rm(path.join(dir, "icon.png"));
      expect(readPluginIcon(dir, undefined).icon).toBeUndefined();
    } finally {
      await fs.rm(dir, { recursive: true });
    }
  });
});

/** A PNG-shaped byte string: the signature, then IHDR, IDAT and IEND chunk framing. */
function validPngBytes(): Uint8Array {
  const chunk = (type: string, data: Uint8Array): Uint8Array => {
    // A chunk header is a 4-byte big-endian length, then the type, the data and the CRC.
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "latin1"), Buffer.from(data)]);
    return Uint8Array.from([...length, ...body, ...crc32(body)]);
  };
  // IHDR: width 1, height 1, bit depth 8, color type 0 (grayscale), the rest zero.
  const ihdr = Uint8Array.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0]);
  // IDAT: a zlib stream the renderer can actually inflate — one grayscale scanline
  // (filter byte 0, then the single pixel) compressed here, never hand-assembled.
  const idat = deflateSync(Uint8Array.from([0, 0x7f]));
  return Uint8Array.from([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...chunk("IHDR", ihdr),
    ...chunk("IDAT", idat),
    ...chunk("IEND", new Uint8Array(0)),
  ]);
}

/** The PNG chunk CRC (polynomial 0xedb88320), stored big-endian as PNG lays it down. */
function crc32(body: Buffer): Uint8Array {
  let crc = 0xffffffff;
  for (const byte of body) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  crc = ~crc >>> 0;
  return Uint8Array.from([
    (crc >>> 24) & 0xff,
    (crc >>> 16) & 0xff,
    (crc >>> 8) & 0xff,
    crc & 0xff,
  ]);
}

/** Writes `files` under `dir` (paths relative to it; a Uint8Array is written as bytes). */
async function write(dir: string, files: Record<string, string | Uint8Array>): Promise<void> {
  for (const [rel, data] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
    await fs.writeFile(path.join(dir, rel), data);
  }
}

describe("shipped packages, on a fixture library", () => {
  let root: string | null = null;

  afterEach(async () => {
    usePushedPluginLibrary(null);
    if (root !== null) await fs.rm(root, { recursive: true, force: true });
    root = null;
  });

  /** A host package holding one plugin, `@penguinharness/sample`, made of `files`; the library is pointed at it. */
  async function library(files: Record<string, string>): Promise<void> {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-plugin-versions-"));
    await libraryHost(root, { "@penguinharness/sample": files });
    usePushedPluginLibrary(root);
  }

  /** The sample package: its npm fields, a card with the short descriptions, and `content`. */
  const sample = (content: PluginContent = {}) =>
    pluginPackage(
      { name: "@penguinharness/sample", version: "3.1.4", description: "Sample." },
      {
        ...content,
        card: { shortDescription: "Short.", shortDescriptionZh: "短。", ...content.card },
      },
    );

  it("keeps each skill's own dated version through the stamp, gives the hook package its contribution's version and commands, and the plugin its npm version — recorded on each part as well", async () => {
    await library({
      ...sample({
        card: { descriptionZh: "示例。" },
        skills: ["one", "two"],
        hooks: { version: "2026.09.02.3", stop: [{ command: "stop.mjs", timeout: 30 }] },
      }),
      "skills/one/SKILL.md": skillFile("one", "2026.09.01.2"),
      "skills/two/SKILL.md": skillFile("two", "2026.08.15.1"),
      "hooks/stop.mjs": "export {};\n",
    });
    const plugin = libraryPlugin("sample")!;
    expect(plugin.version).toBe("3.1.4");
    expect(plugin.skills.map((s) => [s.name, s.version])).toEqual([
      ["one", "2026.09.01.2"],
      ["two", "2026.08.15.1"],
    ]);
    // What an install writes carries the same version, beside the stamped short description
    // and the plugin's npm version it came with.
    for (const skill of plugin.skills) {
      expect(parseSkillFrontmatter(skill.content)).toMatchObject({
        version: skill.version,
        shortDescription: "Short.",
        pluginVersion: "3.1.4",
      });
    }
    // The hooks.json an install writes, field for field.
    expect(plugin.hooks).toEqual({
      manifest: {
        name: "sample",
        description: "Sample.",
        description_zh: "示例。",
        version: "2026.09.02.3",
        plugin_version: "3.1.4",
        stop: [{ command: "stop.mjs", timeout: 30 }],
        pre_tool_use: [],
        user_prompt: [],
      },
      files: { "stop.mjs": "export {};\n" },
    });
  });

  it("reads only what is declared: an undeclared skill, an undeclared hooks/ and an unlisted module's contributions fail a shipped package", async () => {
    await library({
      ...sample({ skills: ["one"] }),
      "skills/one/SKILL.md": skillFile("one", "2026.09.01.2"),
      "skills/stray/SKILL.md": skillFile("stray", "2026.09.01.2"),
    });
    expect(() => libraryPlugin("sample")).toThrow(
      /skills\/stray is not declared by a skills contribution/,
    );
    await fs.rm(root!, { recursive: true, force: true });

    await library({ ...sample({ skills: [] }), "hooks/stop.mjs": "export {};\n" });
    expect(() => libraryPlugin("sample")).toThrow(
      /hooks\/ is not declared by a hooks contribution/,
    );
    await fs.rm(root!, { recursive: true, force: true });

    // A module the default export does not list is not booted, so it is not the package's either.
    const table = pluginTable("@penguinharness/sample", { skills: ["one"] });
    (table.plugin as { modules: string[] }).modules = [];
    await library({
      ...sample(),
      "ifaces.json": JSON.stringify(table),
      "skills/one/SKILL.md": skillFile("one", "2026.09.01.2"),
    });
    expect(() => libraryPlugin("sample")).toThrow(/skills\/one is not declared/);
  });

  it("keeps a shipped standalone server module out of Agent lists, installs and package lookups", async () => {
    const files = pluginPackage(
      { name: "@penguinharness/sample", main: "./dist/index.js" },
      { card: { preinstall: true } },
    );
    await library({
      ...files,
      "dist/index.js": "export default {};",
      "README.md": "Native engine",
    });
    expect(loadLibraryPlugins()).toEqual([]);
    expect(loadPreinstalledPlugins()).toEqual([]);
    expect(libraryPlugin("sample")).toBeUndefined();
    expect(libraryPluginPackage("sample")).toBeUndefined();
    expect(libraryPluginReadme("sample")).toBeUndefined();
  });

  it("refuses a shipped skill without a dated version, and a shipped package that was never built, naming the file", async () => {
    await library({ ...sample({ skills: ["one"] }), "skills/one/SKILL.md": skillFile("one") });
    expect(() => libraryPlugin("sample")).toThrow(/skills[/\\]one[/\\]SKILL\.md: version/);
    await fs.rm(root!, { recursive: true, force: true });

    const { "ifaces.json": _table, ...unbuilt } = sample({ skills: ["one"] });
    await library({ ...unbuilt, "skills/one/SKILL.md": skillFile("one", "2026.09.01.2") });
    expect(() => loadLibraryPlugins()).toThrow(/has no ifaces\.json: build the package/);
  });

  it("fails the library for a shipped package with any warning-level fault, naming the entry", async () => {
    await library({
      ...sample({ card: { category: 7 }, skills: ["one"] }),
      "skills/one/SKILL.md": skillFile("one", "2026.09.01.2"),
    });
    expect(() => loadLibraryPlugins()).toThrow(
      /FixturePlugin\.contributes\["PluginLibraryModule\.cards"\]\[0\]\.category must be a string/,
    );
    await fs.rm(root!, { recursive: true, force: true });

    await library({
      ...sample({
        skills: ["one"],
        mcpServers: [{ name: "nowhere", config: { transport: "ws" } }],
      }),
      "skills/one/SKILL.md": skillFile("one", "2026.09.01.2"),
    });
    expect(() => loadLibraryPlugins()).toThrow(/the MCP server "nowhere"/);
  });
});

describe("the library's reading, on a fixture library", () => {
  let root: string | null = null;

  afterEach(async () => {
    usePushedPluginLibrary(null);
    if (root !== null) await fs.rm(root, { recursive: true, force: true });
    root = null;
  });

  /** A host package holding `plugins` (unscoped name → what it declares, and its files); the library is pointed at it. */
  async function library(
    plugins: Record<string, { content: PluginContent; files: Record<string, string> }>,
  ): Promise<void> {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-plugin-library-"));
    const packages = Object.entries(plugins).map(([name, { content, files }]) => [
      `@penguinharness/${name}`,
      {
        ...pluginPackage(
          { name: `@penguinharness/${name}`, description: `${name}.` },
          {
            ...content,
            card: { shortDescription: "Short.", shortDescriptionZh: "短。", ...content.card },
          },
        ),
        ...files,
      },
    ]);
    await libraryHost(root, Object.fromEntries(packages));
    usePushedPluginLibrary(root);
  }

  it("leaves a plugin whose card sets preinstall: false out of the preinstalled set, and keeps it in the library", async () => {
    await library({
      auto: {
        content: { skills: ["auto"] },
        files: { "skills/auto/SKILL.md": skillFile("auto", "2026.10.01.1") },
      },
      manual: {
        content: { card: { preinstall: false }, skills: ["manual"] },
        files: { "skills/manual/SKILL.md": skillFile("manual", "2026.10.01.1") },
      },
    });

    expect(loadLibraryPlugins().map((p) => p.name)).toEqual(["auto", "manual"]);
    expect(loadPreinstalledPlugins().map((p) => p.name)).toEqual(["auto"]);
  });

  it("leaves a plugin an embedder excluded out of the preinstalled set until the exclusion is lifted", async () => {
    await library({
      kept: {
        content: { skills: ["kept"] },
        files: { "skills/kept/SKILL.md": skillFile("kept", "2026.10.01.1") },
      },
      heavy: {
        content: { skills: ["heavy"] },
        files: { "skills/heavy/SKILL.md": skillFile("heavy", "2026.10.01.1") },
      },
    });
    try {
      usePreinstallExclusions(["heavy"]);
      expect(loadPreinstalledPlugins().map((p) => p.name)).toEqual(["kept"]);
      expect(loadLibraryPlugins().map((p) => p.name)).toEqual(["heavy", "kept"]);
    } finally {
      usePreinstallExclusions([]);
    }
    expect(loadPreinstalledPlugins().map((p) => p.name)).toEqual(["heavy", "kept"]);
  });

  it("puts a plugin whose card sets defaultInstall: true, and only it, in the set every new Agent gets", async () => {
    await library({
      plain: {
        content: { skills: ["plain"] },
        files: { "skills/plain/SKILL.md": skillFile("plain", "2026.10.01.1") },
      },
      mode: {
        content: { card: { defaultInstall: true, preinstall: false }, skills: ["mode"] },
        files: { "skills/mode/SKILL.md": skillFile("mode", "2026.10.01.1") },
      },
    });

    expect(loadDefaultInstallPlugins().map((p) => p.name)).toEqual(["mode"]);
    // The two sets are independent: default_agent's is `preinstall`'s.
    expect(loadPreinstalledPlugins().map((p) => p.name)).toEqual(["plain"]);
  });

  it("fails a shipped package whose card's defaultInstall is not true or false", async () => {
    await library({
      odd: {
        content: { card: { defaultInstall: "yes" }, skills: ["odd"] },
        files: { "skills/odd/SKILL.md": skillFile("odd", "2026.10.01.1") },
      },
    });

    expect(() => loadLibraryPlugins()).toThrow(/defaultInstall must be true or false/);
  });

  it("finds a plugin, and a skill by its own name with the plugin that ships it; an unknown or illegal name finds nothing", async () => {
    await library({
      merged: {
        content: { skills: ["first", "second"] },
        files: {
          "skills/first/SKILL.md": skillFile("first", "2026.10.01.1"),
          "skills/second/SKILL.md": skillFile("second", "2026.10.01.1"),
        },
      },
    });

    expect(libraryPlugin("merged")?.skills.map((s) => s.name)).toEqual(["first", "second"]);
    expect(librarySkill("second")?.plugin.name).toBe("merged");
    // A plugin's name is not a skill's.
    expect(librarySkill("merged")).toBeUndefined();
    expect(libraryPlugin("does-not-exist")).toBeUndefined();
    expect(libraryPlugin("../etc")).toBeUndefined();
    expect(librarySkill("..")).toBeUndefined();
  });

  it("reads a hook package: the manifest it installs, with its points as declared, and every hooks/ file", async () => {
    const hooks = {
      version: "2026.10.04.1",
      stop: [{ command: "stop.mjs", timeout: 60 }],
      user_prompt: [{ command: "start.mjs", timeout: 60, trigger: "host" }],
    };
    await library({
      looper: {
        content: { card: { descriptionZh: "循环。" }, hooks },
        files: {
          "hooks/start.mjs": "export {};\n",
          "hooks/stop.mjs": "export {};\n",
          "hooks/lib.mjs": "export {};\n",
        },
      },
    });

    const looper = libraryPlugin("looper")!;
    expect(looper.skills).toEqual([]);
    expect(looper.hooks?.manifest).toMatchObject({
      name: "looper",
      description: "looper.",
      description_zh: "循环。",
      version: "2026.10.04.1",
      stop: hooks.stop,
      pre_tool_use: [],
      user_prompt: hooks.user_prompt,
    });
    expect(Object.keys(looper.hooks!.files).sort()).toEqual(["lib.mjs", "start.mjs", "stop.mjs"]);
  });

  it("offers a conversation mode for a hook package with a command at any point, under the card's own name for it", async () => {
    const card = {
      composerMode: true,
      composerTitle: "Watch mode",
      composerTitleZh: "值守模式",
      composerDescription: "Looks again before stopping",
    };
    const stop = [{ command: "stop.mjs", timeout: 60 }];
    await library({
      watcher: {
        content: { card, hooks: { version: "2026.10.04.1", stop } },
        files: { "hooks/stop.mjs": "export {};\n" },
      },
      quiet: {
        content: {
          card: { ...card, composerMode: false },
          hooks: { version: "2026.10.04.1", stop },
        },
        files: { "hooks/stop.mjs": "export {};\n" },
      },
    });

    expect(libraryPlugin("watcher")).toMatchObject(card);
    const quiet = libraryPlugin("quiet")!;
    expect(quiet.composerMode).toBeUndefined();
    expect(quiet.composerTitle).toBeUndefined();
  });
});

describe("packages the operator installed on the server", () => {
  let root: string | null = null;

  afterEach(async () => {
    usePushedPluginLibrary(null);
    useInstalledPluginPrefix(null);
    vi.restoreAllMocks();
    if (root !== null) await fs.rm(root, { recursive: true, force: true });
    root = null;
  });

  /**
   * A shipped library of one plugin (`@penguinharness/sample`) and a server prefix whose
   * package.json depends on `installed`; every package is written under node_modules.
   */
  async function setUp(
    installed: string[],
    packages: Record<string, Record<string, string | Uint8Array>>,
  ): Promise<void> {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-installed-plugins-"));
    const host = await libraryHost(path.join(root, "host"), {
      "@penguinharness/sample": {
        ...pluginPackage(
          { name: "@penguinharness/sample", description: "Sample." },
          { skills: ["sample"] },
        ),
        "skills/sample/SKILL.md": skillFile("sample", "2026.09.01.1", "Body.\n"),
      },
    });
    const prefix = path.join(root, "prefix");
    await writeFiles(prefix, {
      "package.json": JSON.stringify({
        name: "penguin-plugins",
        private: true,
        dependencies: Object.fromEntries(installed.map((name) => [name, "*"])),
      }),
    });
    for (const [name, files] of Object.entries(packages)) {
      await writeFiles(path.join(prefix, "node_modules", ...name.split("/")), files);
    }
    usePushedPluginLibrary(host);
    useInstalledPluginPrefix(prefix);
  }

  /** An operator's package of one skill, `notes`, with `content` declared beside it. */
  const notes = (name: string, content: PluginContent = {}): Record<string, string> => ({
    ...pluginPackage(
      { name, version: "2.0.0", description: "Notes." },
      { skills: ["notes"], ...content, card: { preinstall: true, ...content.card } },
    ),
    "skills/notes/SKILL.md": skillFile("notes", "2026.10.01.1", "Body.\n"),
  });

  /** The warnings the loader logged, as one string. */
  const logged = (warn: { mock: { calls: unknown[][] } }) =>
    warn.mock.calls.map((call) => String(call[0])).join("\n");

  it("lists a package of Skills the operator installed, as installed and never preinstalled", async () => {
    await setUp(["@acme/notes"], {
      "@acme/notes": notes("@acme/notes", { card: { defaultInstall: true } }),
    });
    expect(loadLibraryPlugins().map((p) => [p.name, p.packageName, p.source])).toEqual([
      ["notes", "@acme/notes", "installed"],
      ["sample", "@penguinharness/sample", undefined],
    ]);
    expect(libraryPlugin("notes")).toMatchObject({
      version: "2.0.0",
      preinstall: false,
      defaultInstall: false,
    });
    expect(loadPreinstalledPlugins().map((p) => p.name)).toEqual(["sample"]);
    // The operator chose it for the server, not for every new Agent, whatever its card says.
    expect(loadDefaultInstallPlugins()).toEqual([]);
    expect(libraryPluginPackage("notes")).toMatchObject({
      packageName: "@acme/notes",
      version: "2.0.0",
    });
  });

  it("leaves out a package of server modules alone, a name the build ships, a table that contributes nothing, and npm's own dependencies", async () => {
    await setUp(["@acme/sandbox-x", "@other/sample", "@acme/nothing"], {
      // A server module's card, beside its code: nothing to install into an Agent.
      "@acme/sandbox-x": {
        ...pluginPackage(
          { name: "@acme/sandbox-x", main: "./index.js" },
          { card: { category: "sandbox" } },
        ),
        "index.js": "export default {};\n",
      },
      "@other/sample": notes("@other/sample"),
      // An empty server list is no content.
      "@acme/nothing": pluginPackage({ name: "@acme/nothing" }, { mcpServers: [] }),
      // Installed by npm beside the packages the prefix asked for, not by the operator.
      "left-pad": notes("left-pad"),
    });
    expect(loadLibraryPlugins().map((p) => [p.name, p.packageName])).toEqual([
      ["sample", "@penguinharness/sample"],
    ]);
  });

  it("leaves out a package still written with the retired penguin block, and one whose table will not read, each with a warning, and still loads the library", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await setUp(["@ported/cloudflare", "@acme/garbled", "@acme/notes"], {
      // The shape every package had before its content became contributions: no ifaces.json.
      "@ported/cloudflare": {
        "package.json": JSON.stringify({
          name: "@ported/cloudflare",
          version: "0.1.2",
          penguin: { mcp_servers: [{ name: "cf", config: { url: "https://cf.example.com" } }] },
        }),
        "skills/cf/SKILL.md": skillFile("cf", "2026.10.01.1"),
      },
      "@acme/garbled": { ...notes("@acme/garbled"), "ifaces.json": "{ not json" },
      "@acme/notes": notes("@acme/notes"),
    });
    expect(loadLibraryPlugins().map((p) => p.name)).toEqual(["notes", "sample"]);
    expect(libraryPlugin("cloudflare")).toBeUndefined();
    const said = logged(warn);
    expect(said).toContain(
      "@ported/cloudflare uses the retired `penguin` manifest and is not listed: port it again with the plugin-porting Skill",
    );
    expect(said).toContain("@acme/garbled is installed but not listed");
  });

  it("leaves an installed package that will not read out, with a warning, and still loads the library", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await setUp(["@acme/broken", "@acme/notes"], {
      // No release version: nothing can say which version of it is installed.
      "@acme/broken": {
        ...notes("@acme/broken"),
        "package.json": JSON.stringify({ name: "@acme/broken", description: "Broken." }),
      },
      "@acme/notes": notes("@acme/notes"),
    });
    expect(loadLibraryPlugins().map((p) => p.name)).toEqual(["notes", "sample"]);
    expect(libraryPlugin("broken")).toBeUndefined();
    expect(logged(warn)).toContain("@acme/broken is installed but not listed");
  });

  it("reads a package that carries only a name, a version and a skill: its skill, and nothing invented", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await setUp(["bare"], {
      bare: {
        ...pluginPackage({ name: "bare", version: "0.1.0" }, { skills: ["bare"] }),
        "skills/bare/SKILL.md": skillFile("bare", "2026.10.01.1"),
      },
    });
    const bare = libraryPlugin("bare")!;
    expect(bare).toMatchObject({ name: "bare", version: "0.1.0", description: "" });
    for (const key of [
      "title",
      "shortDescription",
      "category",
      "icon",
      "quickStart",
      "onboarding",
      "hooks",
    ]) {
      expect(bare, key).not.toHaveProperty(key);
    }
    expect(bare.skills.map((s) => s.name)).toEqual(["bare"]);
    expect(
      loadPluginGroups()
        .find((g) => g.id === "other")
        ?.plugins.map((p) => p.name),
    ).toContain("bare");
    // Absent is not a fault: nothing to warn about.
    expect(warn).not.toHaveBeenCalled();
  });

  it("lists through what a shipped package fails on, with the field missing and a warning", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await setUp(["@acme/notes"], {
      "@acme/notes": notes("@acme/notes", {
        card: {
          category: ["office-productivity"],
          title: "Notes",
          quickStart: { prompt: "Take a note.", skills: ["notes", "elsewhere"] },
          onboarding: "missing-wb",
        },
      }),
    });
    const plugin = libraryPlugin("notes")!;
    expect(plugin.title).toBe("Notes");
    expect(plugin).not.toHaveProperty("category");
    expect(plugin.quickStart).toEqual({ prompt: "Take a note.", skills: ["notes"] });
    expect(logged(warn)).toContain(".category must be a string; ignored");
    expect(plugin).not.toHaveProperty("onboarding");
    expect(logged(warn)).toContain("names skills the package does not ship (elsewhere)");
    expect(logged(warn)).toContain("names a workbench the package does not ship (missing-wb)");
  });

  it("lists the skills of a package whose hook package has no dated version, and no hook package", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await setUp(["@acme/notes"], {
      "@acme/notes": {
        ...notes("@acme/notes", { hooks: { version: "soon", stop: [{ command: "stop.mjs" }] } }),
        "hooks/stop.mjs": "export {};\n",
      },
    });
    const plugin = libraryPlugin("notes")!;
    expect(plugin.skills.map((s) => s.name)).toEqual(["notes"]);
    expect(plugin.hooks).toBeUndefined();
    expect(logged(warn)).toContain('.version must be YYYY.MM.DD.N, got "soon"');
  });

  it("reads a skill without a version as unversioned, which its installed copy is never behind", async () => {
    await setUp(["@acme/notes"], {
      "@acme/notes": { ...notes("@acme/notes"), "skills/notes/SKILL.md": skillFile("notes") },
    });
    const [skill] = libraryPlugin("notes")!.skills;
    expect(skill!.version).toBe("");
    // What an install writes carries no version either, and compares equal to the library's.
    const installed = parseSkillFrontmatter(skill!.content)!;
    expect(skill!.content).not.toMatch(/^version:/m);
    expect(comparePluginVersions(installed.version, skill!.version)).toBe(0);
  });

  it("drops an icon with a script, an event handler, a link, over 256 KB or mislabelled, and keeps a clean one in its own format", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const plain = `<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M2 2h20v20H2z"/></svg>\n`;
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
    const oversized = new Uint8Array(300 * 1024);
    oversized.set(png);
    const unsafe: Record<string, [string, string | Uint8Array]> = {
      script: [
        "art/logo.svg",
        `<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`,
      ],
      handler: [
        "art/logo.svg",
        `<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><path d="M0 0"/></svg>`,
      ],
      link: [
        "art/logo.svg",
        `<svg xmlns="http://www.w3.org/2000/svg"><image href="https://example.invalid/t.png"/></svg>`,
      ],
      large: ["art/logo.png", oversized],
      mislabelled: ["art/logo.png", plain],
    };
    await setUp(
      ["@acme/plain", "@acme/photo", ...Object.keys(unsafe).map((k) => `@acme/${k}`)],
      Object.fromEntries([
        ["@acme/plain", { ...notes("@acme/plain"), "icon.svg": plain }],
        ["@acme/photo", { ...notes("@acme/photo"), "icon.png": png }],
        ...Object.entries(unsafe).map(([k, [file, data]]) => [
          `@acme/${k}`,
          { ...notes(`@acme/${k}`, { card: { icon: file } }), [file]: data },
        ]),
      ]),
    );
    const icons = Object.fromEntries(loadLibraryPlugins().map((p) => [p.name, p.icon]));
    // A line icon in currentColor takes the text colour; a raster image is drawn as itself.
    expect(icons.plain).toMatchObject({ format: "svg", tint: true });
    expect(icons.photo).toEqual({ format: "png", bytes: png, tint: false });
    // Every skill of the package wears its icon.
    expect(libraryPlugin("photo")!.skills[0]!.icon).toEqual(icons.photo);
    for (const name of Object.keys(unsafe)) expect(icons[name], name).toBeUndefined();
    // A skill of a package without an icon installs without one (the book glyph).
    expect(libraryPlugin("script")!.skills[0]).not.toHaveProperty("icon");
    expect(logged(warn)).toContain("is larger than 256 KB");
    expect(logged(warn)).toContain("is named as PNG but its bytes are SVG");
  });

  it("keeps a card's full-colour icon beside its mark, and drops a monochrome, missing or mislabelled one with a warning, the mark kept", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const mark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M2 2h20v20H2z"/></svg>`;
    const colour = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#0f766e"/></svg>`;
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
    const withColour = (
      name: string,
      colorIcon: string,
      files: Record<string, string | Uint8Array>,
    ) => ({
      ...notes(name, { card: { icon: "mark.svg", colorIcon } }),
      "mark.svg": mark,
      ...files,
    });
    await setUp(["@acme/vivid", "@acme/photo", "@acme/flat", "@acme/absent", "@acme/mislabelled"], {
      "@acme/vivid": withColour("@acme/vivid", "icon.svg", { "icon.svg": colour }),
      "@acme/photo": withColour("@acme/photo", "art/icon.png", { "art/icon.png": png }),
      "@acme/flat": withColour("@acme/flat", "flat.svg", { "flat.svg": mark }),
      "@acme/absent": withColour("@acme/absent", "none.svg", {}),
      "@acme/mislabelled": withColour("@acme/mislabelled", "icon.png", { "icon.png": colour }),
    });
    const byName = new Map(loadLibraryPlugins().map((p) => [p.name, p]));
    // The mark stays the icon; the colour icon is its own image, never tinted, SVG or raster.
    expect(byName.get("vivid")?.icon).toMatchObject({ format: "svg", tint: true });
    expect(byName.get("vivid")?.colorIcon).toMatchObject({ format: "svg", tint: false });
    expect(byName.get("photo")?.colorIcon).toEqual({ format: "png", bytes: png, tint: false });
    // Skills wear the mark, never the colour icon.
    expect(libraryPlugin("vivid")!.skills[0]!.icon).toEqual(byName.get("vivid")?.icon);
    for (const name of ["flat", "absent", "mislabelled"]) {
      expect(byName.get(name)?.colorIcon, name).toBeUndefined();
      expect(byName.get(name)?.icon, name).toMatchObject({ format: "svg", tint: true });
    }
    expect(logged(warn)).toContain(
      "card.colorIcon (flat.svg) is a monochrome SVG, which belongs in icon; ignored",
    );
    expect(logged(warn)).toContain("card.colorIcon (none.svg) does not exist; ignored");
    expect(logged(warn)).toContain("is named as PNG but its bytes are SVG");
  });

  it("leaves a binary file out of a skill, and installs the text files beside it as they are, a byte-order mark included", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xff, 0xfe]);
    await setUp(["@acme/notes"], {
      "@acme/notes": {
        ...notes("@acme/notes"),
        "skills/notes/assets/logo.png": png,
        "skills/notes/references/api.md": "# API\n",
        "skills/notes/scripts/setup.ps1": "﻿Write-Output 'ready'\n",
      },
    });
    const [skill] = libraryPlugin("notes")!.skills;
    expect(Object.keys(skill!.files ?? {}).sort()).toEqual([
      "references/api.md",
      "scripts/setup.ps1",
    ]);
    expect(skill!.files?.["scripts/setup.ps1"]).toBe("﻿Write-Output 'ready'\n");
    expect(logged(warn)).toContain("skills/notes/assets/logo.png is not a text file");
  });

  it("leaves out a skill entry whose name is not a skill name, or not its directory's, with a warning, and lists the rest", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await setUp(["@acme/notes"], {
      "@acme/notes": {
        ...notes("@acme/notes", {
          skills: ["notes", "pdf.tools", { name: "elsewhere", path: "skills/other" }],
        }),
        "skills/pdf.tools/SKILL.md": skillFile("pdf.tools", "2026.10.01.1"),
        "skills/other/SKILL.md": skillFile("other", "2026.10.01.1"),
      },
    });
    // What the library lists is what an install writes: nothing an Agent's skills folder refuses.
    expect(libraryPlugin("notes")!.skills.map((s) => s.name)).toEqual(["notes"]);
    const said = logged(warn);
    expect(said).toContain('[1].name is not a skill name (letters, digits, "_" and "-")');
    expect(said).toContain(
      'the skill name "elsewhere" is not the name of its directory skills/other',
    );
  });

  it("lists a package of MCP servers alone, each server with every vault key it references", async () => {
    const config = {
      transport: "http",
      url: "https://mail.example.com/mcp",
      headers: { "X-Team": "${MAIL_TEAM}" },
      oauth: {
        scopes: ["mail.read"],
        client_id: "${MAIL_CLIENT_ID}",
        client_secret: "${MAIL_CLIENT_SECRET}",
      },
    };
    const setup = [
      {
        key: "MAIL_CLIENT_ID",
        label: "OAuth client ID",
        labelZh: "OAuth 客户端 ID",
        help: "https://console.example.com/credentials",
      },
    ];
    await setUp(["@acme/mail"], {
      "@acme/mail": pluginPackage(
        { name: "@acme/mail", version: "0.1.9", description: "Mail." },
        { mcpServers: [{ name: "mail", config, setup }] },
      ),
    });
    const mail = libraryPlugin("mail")!;
    expect(mail).toMatchObject({ source: "installed", version: "0.1.9", skills: [] });
    expect(mail.hooks).toBeUndefined();
    expect(mail.mcpServers).toEqual([
      {
        name: "mail",
        config,
        oauth: true,
        setup: [...setup, { key: "MAIL_TEAM" }, { key: "MAIL_CLIENT_SECRET" }],
      },
    ]);
  });

  it("drops a server entry the resolver refuses, a bad or repeated server name and an unreferenced setup key, one warning each", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await setUp(["@acme/tools"], {
      "@acme/tools": pluginPackage(
        { name: "@acme/tools" },
        {
          mcpServers: [
            { name: "local", config: { command: "node", args: ["${PLUGIN_ROOT}/server.mjs"] } },
            { name: "nowhere", config: { transport: "ws", url: "wss://tools.example.com" } },
            { name: "moving", config: { url: "https://${TOOLS_HOST}/mcp" } },
            { name: "bad name", config: { command: "x" } },
            { name: "local", config: { command: "again" } },
            { name: "extra", config: { command: "x" }, setup: [{ key: "UNUSED" }] },
          ],
        },
      ),
    });
    expect(libraryPlugin("tools")!.mcpServers.map((s) => [s.name, s.setup])).toEqual([
      ["local", []],
      ["extra", []],
    ]);
    const said = logged(warn);
    expect(said).toContain('the MCP server "nowhere": unknown transport');
    expect(said).toContain('the MCP server "moving"');
    expect(said).toContain('["PluginLibraryModule.mcpServers"][3].name must be a server name');
    expect(said).toContain('the server name "local" is used twice');
    expect(said).toContain("setup key UNUSED, which its config never references");
  });

  it("reads a local package directory the way the library will (readLibraryPackage), refusing one without a release version or never built", async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-library-package-"));
    await writeFiles(path.join(root, "ok"), notes("@acme/notes"));
    const { "ifaces.json": _table, ...unbuilt } = notes("@acme/unbuilt");
    await writeFiles(path.join(root, "unbuilt"), unbuilt);
    await writeFiles(path.join(root, "bad"), {
      ...notes("@acme/bad"),
      "package.json": JSON.stringify({ name: "@acme/bad", version: "next" }),
    });
    expect(readLibraryPackage(path.join(root, "ok"))).toMatchObject({
      name: "notes",
      packageName: "@acme/notes",
      source: "installed",
    });
    expect(() => readLibraryPackage(path.join(root!, "bad"))).toThrow(
      /package\.json: the package carries no release version/,
    );
    expect(() => readLibraryPackage(path.join(root!, "unbuilt"))).toThrow(/has no ifaces\.json/);
  });
});

describe("libraryParts: what kind a package is, by its table", () => {
  let root: string | null = null;
  afterEach(async () => {
    if (root !== null) await fs.rm(root, { recursive: true, force: true });
    root = null;
  });

  async function parts(files: Record<string, string>) {
    root ??= await fs.mkdtemp(path.join(os.tmpdir(), "penguin-library-parts-"));
    const dir = await fs.mkdtemp(path.join(root, "pkg-"));
    await writeFiles(dir, files);
    return libraryParts(dir);
  }

  it("reads a content package's parts, and no server modules without a code entry", async () => {
    expect(
      await parts(
        pluginPackage(
          { name: "@acme/notes" },
          {
            skills: ["notes"],
            hooks: { version: "2026.10.01.1" },
            mcpServers: [{ name: "m", config: { command: "x" } }],
          },
        ),
      ),
    ).toEqual({ skills: true, hooks: true, mcp: true, workbenches: false, modules: false });
  });

  it("reads server modules from a table that lists them beside a code entry, and a card alone as nothing an Agent installs", async () => {
    expect(
      await parts({
        ...pluginPackage(
          { name: "@acme/box", main: "./dist/index.js" },
          { card: { title: "Box" } },
        ),
        "dist/index.js": "export default {};\n",
      }),
    ).toEqual({ skills: false, hooks: false, mcp: false, workbenches: false, modules: true });
    expect(
      await parts(pluginPackage({ name: "@acme/box", main: "./dist/index.js" }, { card: {} })),
    ).toEqual({ skills: false, hooks: false, mcp: false, workbenches: false, modules: false });
  });

  it("reads an unbuilt package, or one whose table will not read, as carrying nothing", async () => {
    const none = { skills: false, hooks: false, mcp: false, workbenches: false, modules: false };
    expect(
      await parts({ "package.json": JSON.stringify({ name: "x", version: "1.0.0" }) }),
    ).toEqual(none);
    expect(
      await parts({
        "package.json": JSON.stringify({ name: "x", version: "1.0.0" }),
        "ifaces.json": "[]",
      }),
    ).toEqual(none);
  });
});

describe("parseSkillFrontmatter", () => {
  it("parses name/description/version and the optional short descriptions; values may contain colons", () => {
    const meta = parseSkillFrontmatter(
      "---\nname: x\ndescription: a: b\nshort_description: s\nshort_description_zh: 中\nversion: 2026.08.29.3\n---\nbody",
    );
    expect(meta).toEqual({
      name: "x",
      description: "a: b",
      shortDescription: "s",
      shortDescriptionZh: "中",
      version: "2026.08.29.3",
    });
  });

  it("keeps the legacy version spelling an installed copy from before the rename carries", () => {
    expect(parseSkillFrontmatter("---\nname: x\nversion: 2026-08-29.3\n---\nbody")).toEqual({
      name: "x",
      description: "",
      version: "2026-08-29.3",
    });
  });

  it("tolerates a BOM and CRLF, drops a malformed version to the empty string, and needs a name", () => {
    expect(parseSkillFrontmatter("﻿---\r\nname: x\r\nversion: 9\r\n---\r\nbody")).toEqual({
      name: "x",
      description: "",
      version: "",
    });
    expect(parseSkillFrontmatter("no frontmatter")).toBeNull();
    expect(parseSkillFrontmatter("---\ndescription: d\n---\n")).toBeNull();
  });

  it("reads frontmatter as YAML: a quoted value is read without its quotes", () => {
    expect(
      parseSkillFrontmatter(
        "---\nname: x\ndescription: \"Use it when: the user asks\"\nshort_description: 's: t'\nversion: 2026.08.29.3\n---\nbody",
      ),
    ).toEqual({
      name: "x",
      description: "Use it when: the user asks",
      shortDescription: "s: t",
      version: "2026.08.29.3",
    });
    // A multi-line YAML value is read whole, not cut at its first line.
    expect(
      parseSkillFrontmatter(
        "---\nname: x\ndescription: >-\n  first line\n  second line\nshort_description: |-\n  a\n  b\n---\nbody",
      ),
    ).toEqual({
      name: "x",
      description: "first line second line",
      shortDescription: "a\nb",
      version: "",
    });
    // A block that is not a mapping is no frontmatter.
    expect(parseSkillFrontmatter("---\n- name\n---\nbody")).toBeNull();
  });

  it("still reads an older installed copy whose unquoted value is not valid YAML", () => {
    // Written by the line-based stamper before frontmatter was YAML: the unquoted ": " is a
    // YAML error, so the block is read line by line as before.
    const old =
      "---\nname: penguin-sdk\ndescription: Build agents: the SDK, its hooks: and more\nshort_description: SDK\nversion: 2026.09.20.2\n---\n\n# Body\n";
    expect(() => parseYaml(/^---\n([\s\S]*?)\n---/.exec(old)![1]!)).toThrow();
    expect(parseSkillFrontmatter(old)).toEqual({
      name: "penguin-sdk",
      description: "Build agents: the SDK, its hooks: and more",
      shortDescription: "SDK",
      version: "2026.09.20.2",
    });
  });

  it("stamps the installed copy's frontmatter as YAML that reads back to the same metadata", () => {
    const fields = {
      name: "x",
      description: `Use it when: the user says "go" and 'stop' — ${"a long description ".repeat(12)}`,
      short_description: "- starts with a dash",
      short_description_zh: "中文：说明 #1",
      version: "2026.08.29.3",
    };
    const front = formatFrontmatter(fields);
    expect(front.startsWith("---\n")).toBe(true);
    expect(front.endsWith("\n---")).toBe(true);
    // One line per field, in order: a long description is not folded.
    expect(front.split("\n").map((line) => line.split(":")[0])).toEqual([
      "---",
      "name",
      "description",
      "short_description",
      "short_description_zh",
      "version",
      "---",
    ]);
    expect(parseYaml(front.slice(4, -3))).toEqual(fields);
    expect(parseSkillFrontmatter(`${front}\n\n# Body\n`)).toEqual({
      name: "x",
      description: fields.description,
      shortDescription: fields.short_description,
      shortDescriptionZh: fields.short_description_zh,
      version: "2026.08.29.3",
    });
    // An absent optional field is left out.
    expect(formatFrontmatter({ name: "x", description: "d", short_description: undefined })).toBe(
      "---\nname: x\ndescription: d\n---",
    );
  });
});

describe("workspacePluginRoot (a checkout reads plugins from the repo's plugins/ directory)", () => {
  /** A workspace checkout as pnpm lays it out: the repo root, its plugins/, and an injected copy of a plugin under .pnpm. */
  async function checkout(opts: { workspaceFile: boolean; packageName: string }) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-plugin-root-"));
    if (opts.workspaceFile)
      await fs.writeFile(path.join(root, "pnpm-workspace.yaml"), "packages:\n");
    const source = path.join(root, "plugins", "sample");
    await fs.mkdir(source, { recursive: true });
    await fs.writeFile(
      path.join(source, "package.json"),
      JSON.stringify({ name: opts.packageName }),
    );
    const injected = path.join(
      root,
      "node_modules/.pnpm/@penguinharness+sample@file+plugins+sample/node_modules/@penguinharness/sample",
    );
    await fs.mkdir(injected, { recursive: true });
    // Where the host package sits in that checkout.
    const host = path.join(root, "packages", "server");
    await fs.mkdir(host, { recursive: true });
    return { root, source, injected, host };
  }

  it("prefers the repo's plugins/<name>/ over pnpm's injected copy inside a workspace checkout", async () => {
    const c = await checkout({ workspaceFile: true, packageName: "@penguinharness/sample" });
    try {
      expect(workspacePluginRoot("sample", c.injected, c.host)).toBe(c.source);
    } finally {
      await fs.rm(c.root, { recursive: true, force: true });
    }
  });

  it("keeps the resolved copy outside a workspace: an npm install and the packed app have no workspace file", async () => {
    const c = await checkout({ workspaceFile: false, packageName: "@penguinharness/sample" });
    try {
      expect(workspacePluginRoot("sample", c.injected, c.host)).toBe(c.injected);
    } finally {
      await fs.rm(c.root, { recursive: true, force: true });
    }
  });

  it("keeps the resolved copy when the workspace directory is not that package", async () => {
    const c = await checkout({ workspaceFile: true, packageName: "@penguinharness/other" });
    try {
      expect(workspacePluginRoot("sample", c.injected, c.host)).toBe(c.injected);
    } finally {
      await fs.rm(c.root, { recursive: true, force: true });
    }
  });
});
