/**
 * The shipped plugin library, as the server reads it: its own package is the library's host (its
 * dependencies name the plugin packages), and each package's content is what its built
 * `ifaces.json` declares. The reader's rules are core's suite (plugins.test.ts, on fixtures);
 * this one holds the shipped packages to them.
 *
 * - Every plugin lists, sorted by name: its npm version, a known category, a description, a dated
 *   version on every part, and at least one part.
 * - Every shipped package reads clean — the loader throws at any warning for a shipped package —
 *   and its card describes it for the Plugins page in both languages, under a known category,
 *   with an `icon.svg` that is monochrome line art, so the page draws it in the text colour; no
 *   package.json escapes its Chinese, and no plugin.json is left anywhere.
 * - Every plugin declares a quick start in both languages naming only its own Skills.
 * - The loader stamps each Skill with its plugin's short descriptions and icon and keeps its own
 *   dated version, the body verbatim; the library SKILL.md carries no short descriptions and no
 *   Skill directory an icon of its own; every Skill asks before it starts; the installable
 *   frontmatter reads back as YAML.
 * - No Skill name ships from two plugins, and the four prompt-optimization toolkits ship one
 *   evaluation reference.
 * - In this checkout every plugin is read from the repo's plugins/<name>/, not a copy.
 * - Given the docs' Plugins page in either language, when its status table is read, then it lists
 *   exactly the shipped plugins, each once, under its card title in that language, with "Yes" for
 *   precisely the ones a new default_agent gets; no shipped plugin installs on every new agent,
 *   which the table has no column for. The table is copied prose, so this is what keeps it true.
 */
import { existsSync, readFileSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import {
  PLUGIN_CATEGORIES,
  PLUGIN_VERSION_PATTERN,
  isLibraryPackage,
  libraryParts,
  libraryPlugin,
  libraryPluginPackage,
  loadLibraryPlugins,
  parsePackageJson,
  parseSkillFrontmatter,
  readPackageCard,
  readPluginTable,
} from "@prismshadow/penguin-core";
import type { LibraryPlugin } from "@prismshadow/penguin-core";

const repo = path.resolve(import.meta.dirname, "../../..");
const pluginsRoot = path.join(repo, "plugins");
const serverPackage = JSON.parse(
  readFileSync(path.join(repo, "packages", "server", "package.json"), "utf8"),
) as { dependencies: Record<string, string>; devDependencies: Record<string, string> };
/** The plugin packages the server ships: its `@penguinharness/*` dependencies. */
const releases = Object.keys(serverPackage.devDependencies).filter(
  (name) =>
    name.startsWith("@penguinharness/") &&
    serverPackage.devDependencies[name]!.startsWith("https://github.com/"),
);
const hostRequire = createRequire(path.join(repo, "packages", "server", "package.json"));
function sourceFor(name: string) {
  const pkg = "@penguinharness/" + name;
  return releases.includes(pkg)
    ? path.dirname(hostRequire.resolve(pkg + "/package.json"))
    : path.join(pluginsRoot, name);
}
const shipped = [...Object.keys(serverPackage.dependencies), ...releases]
  .filter((name) => name.startsWith("@penguinharness/"))
  .sort();

const docsPage = (lang: "en" | "zh") =>
  readFileSync(path.join(repo, "packages", "docs", "content", `plugins.${lang}.md`), "utf8");

/** The status table of the docs' Plugins page in `lang`: one row per `@penguinharness/*` package, as written. */
function docsStatusTable(lang: "en" | "zh") {
  return docsPage(lang)
    .split(/\r?\n/)
    .flatMap((line) => {
      const row = /^\|(.*)\|$/.exec(line);
      const cells = row ? row[1]!.split("|").map((cell) => cell.trim()) : [];
      const pkg = /^`(@penguinharness\/[^`]+)`$/.exec(cells[1] ?? "")?.[1];
      return pkg ? [{ pkg, title: cells[0], defaultAgent: cells[2] }] : [];
    });
}

describe("the shipped library", () => {
  it("lists every plugin sorted by name: its npm version, a category, and a dated version on every part", async () => {
    const plugins = loadLibraryPlugins();
    expect(plugins.map((p) => p.name)).toEqual([...plugins.map((p) => p.name)].sort());
    for (const plugin of plugins) {
      const pkg = JSON.parse(
        await fs.readFile(path.join(sourceFor(plugin.name), "package.json"), "utf8"),
      ) as { version: string };
      expect(plugin.version, plugin.name).toBe(pkg.version);
      for (const skill of plugin.skills) {
        expect(skill.version, `${plugin.name}/${skill.name}`).toMatch(PLUGIN_VERSION_PATTERN);
      }
      if (plugin.hooks !== undefined) {
        expect(plugin.hooks.manifest.version, plugin.name).toMatch(PLUGIN_VERSION_PATTERN);
      }
      for (const workbench of plugin.workbenches ?? []) {
        expect(workbench.version, `${plugin.name}/${workbench.name}`).toMatch(
          PLUGIN_VERSION_PATTERN,
        );
      }
      expect(
        PLUGIN_CATEGORIES.map((c) => c.id),
        plugin.name,
      ).toContain(plugin.category);
      expect(plugin.description.length, plugin.name).toBeGreaterThan(0);
      // A part is a Skill, a hook package or a workbench: an app-only plugin ships just the last.
      expect(
        plugin.skills.length > 0 ||
          plugin.hooks !== undefined ||
          plugin.mcpServers.length > 0 ||
          (plugin.workbenches ?? []).length > 0,
        plugin.name,
      ).toBe(true);
    }
  });

  it("every shipped package reads clean and its card describes it in both languages, under a known category, with a monochrome SVG icon; no plugin.json anywhere", async () => {
    expect(shipped.length).toBeGreaterThan(0);
    for (const packageName of shipped) {
      const dir = packageName.slice("@penguinharness/".length);
      const file = path.join(sourceFor(dir), "package.json");
      const text = await fs.readFile(file, "utf8");
      // Chinese in a manifest is written as real characters, not \uXXXX escapes.
      expect(text, `${dir} package.json escapes`).not.toMatch(/\\u[0-9a-fA-F]{4}/);
      const raw = JSON.parse(text) as { files?: string[] };
      const { manifest, warnings } = parsePackageJson(raw, file);
      expect(warnings, dir).toEqual([]);
      expect(manifest.pluginName, dir).toBe(dir);
      expect(manifest.description, dir).not.toBe("");
      expect(readPluginTable(sourceFor(dir)), `${dir}: build it`).not.toBeNull();
      const { card, icon } = readPackageCard(sourceFor(dir));
      expect(card.shortDescription, dir).toBeDefined();
      expect(card.shortDescriptionZh, dir).toBeDefined();
      if (isLibraryPackage(sourceFor(dir))) {
        expect(
          PLUGIN_CATEGORIES.map((c) => c.id),
          dir,
        ).toContain(card.category);
      } else {
        expect(libraryParts(sourceFor(dir)).modules, dir).toBe(true);
        expect(libraryPlugin(dir), dir).toBeUndefined();
      }
      expect(icon, `${dir} icon`).toMatchObject({ format: "svg", tint: true });
      expect(raw.files ?? [], dir).toContain("ifaces.json");
      expect(raw.files ?? [], dir).not.toContain("plugin.json");
      expect(existsSync(path.join(sourceFor(dir), "plugin.json")), dir).toBe(false);
    }
  });

  it("every library plugin declares a quick start: a demo prompt in both languages, naming only its own skills", () => {
    for (const plugin of loadLibraryPlugins()) {
      const quickStart = plugin.quickStart;
      expect(quickStart, plugin.name).toBeDefined();
      expect(quickStart!.prompt.length, plugin.name).toBeGreaterThan(0);
      expect(quickStart!.promptZh?.length ?? 0, plugin.name).toBeGreaterThan(0);
      for (const skill of quickStart!.skills ?? []) {
        expect(
          plugin.skills.map((s) => s.name),
          plugin.name,
        ).toContain(skill);
      }
    }
  });

  it("stamps the plugin's metadata into each skill: its own version in the file, full installable frontmatter", async () => {
    for (const plugin of loadLibraryPlugins()) {
      // Every built-in plugin ships an icon.
      expect(plugin.icon, `${plugin.name} icon`).toBeDefined();
      for (const skill of plugin.skills) {
        const dir = path.join(sourceFor(plugin.name), "skills", skill.name);
        const file = await fs.readFile(path.join(dir, "SKILL.md"), "utf8");
        // The library file carries name, description and the skill's own dated version; the
        // short descriptions are the card's, stamped in by the loader.
        const fileFront = /^---\n([\s\S]*?)\n---/.exec(file)![1]!;
        expect(fileFront, `${plugin.name}/${skill.name} file frontmatter`).not.toMatch(
          /^(short_description|short_description_zh):/m,
        );
        // The library file's frontmatter is YAML, and carries the skill's dated version.
        expect(
          (parseYaml(fileFront) as { version?: unknown }).version,
          `${plugin.name}/${skill.name}`,
        ).toMatch(PLUGIN_VERSION_PATTERN);
        // The installable content regenerates the frontmatter with the plugin's fields, keeps
        // the skill's own version, and keeps the body verbatim.
        const meta = parseSkillFrontmatter(skill.content)!;
        expect(meta.version, `${plugin.name}/${skill.name} version`).toBe(
          parseSkillFrontmatter(file)!.version,
        );
        expect(skill.version).toBe(meta.version);
        expect(meta.shortDescriptionZh).toBe(plugin.shortDescriptionZh);
        expect(skill.content.endsWith(file.replace(/^---\n[\s\S]*?\n---/, ""))).toBe(true);
        // A skill's icon is its plugin's, stamped by the loader — no skill directory ships
        // an icon.svg of its own.
        expect(skill.icon, `${plugin.name}/${skill.name} icon`).toBe(plugin.icon);
        await expect(fs.access(path.join(dir, "icon.svg"))).rejects.toThrow();
        // Every shipped skill asks before starting when the message only names it.
        expect(skill.content, `${skill.name} lacks ## Before you start`).toMatch(
          /^## Before you start$/m,
        );
        // The installable content carries a valid YAML block that reads back to the stamp.
        const block = /^---\n([\s\S]*?)\n---/.exec(skill.content)![1]!;
        const parsed = parseYaml(block, { schema: "failsafe" }) as Record<string, string>;
        expect(parsed["description"], `${skill.name} description`).toBe(skill.description);
        expect(parsed["version"] ?? "").toBe(skill.version);
      }
    }
  });

  // Plugins' own tests validate complete SKILL.md files through @prismshadow/skills.
  // This one is the library's: it installs into one flat skills/
  // directory, so a second skill of the same name would silently overwrite the first.
  it("ships no skill name from two plugins", () => {
    const owner = new Map<string, string>();
    for (const plugin of loadLibraryPlugins()) {
      for (const skill of plugin.skills) {
        expect(owner.get(skill.name), `${plugin.name}/${skill.name}`).toBeUndefined();
        owner.set(skill.name, plugin.name);
      }
    }
    expect(owner.size).toBeGreaterThan(0);
  });

  it("the docs' Plugins page lists every shipped plugin in both languages, under its card title, saying which ones a new default_agent gets", () => {
    const plugins = loadLibraryPlugins();
    const languages = [
      {
        lang: "en",
        yes: "Yes",
        no: "No",
        selected: "selected for you when you create an agent",
        title: (p: LibraryPlugin) => p.title,
      },
      {
        lang: "zh",
        yes: "是",
        no: "否",
        selected: "创建 Agent 时默认勾选",
        title: (p: LibraryPlugin) => p.titleZh,
      },
    ] as const;
    const byPackage = (a: { pkg: string }, b: { pkg: string }) => a.pkg.localeCompare(b.pkg);
    for (const { lang, yes, no, selected, title } of languages) {
      expect(docsStatusTable(lang).sort(byPackage), lang).toEqual(
        plugins
          .map((p) => ({
            pkg: p.packageName,
            title: title(p) ?? p.name,
            defaultAgent: p.preinstall ? yes : no,
          }))
          .sort(byPackage),
      );
      // The table has no column for the plugins every new agent gets, so the text names them.
      const text = docsPage(lang).replace(/^\|.*$/gm, "");
      for (const plugin of plugins.filter((p) => p.defaultInstall)) {
        expect(text, lang).toContain(title(plugin));
      }
      // The ones every new agent is offered selected are named above the table.
      const line = docsPage(lang)
        .split("\n")
        .find((each) => each.includes(selected));
      const names = plugins.filter((p) => p.defaultInstall).map((p) => title(p) ?? p.name);
      expect(names.filter((name) => !line?.includes(name))).toEqual([]);
    }
  });

  it("reads local plugin sources and the corresponding verified release package for an external plugin", () => {
    for (const plugin of loadLibraryPlugins()) {
      const dir = libraryPluginPackage(plugin.name)!.dir;
      if (releases.includes("@penguinharness/" + plugin.name)) {
        for (const file of ["package.json", "ifaces.json", "icon.svg"]) {
          expect(readFileSync(path.join(dir, file))).toEqual(
            readFileSync(path.join(sourceFor(plugin.name), file)),
          );
        }
      } else expect(dir).toBe(path.join(pluginsRoot, plugin.name));
    }
  });
});
