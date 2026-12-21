import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  libraryPlugin,
  librarySkill,
  loadLibraryPlugins,
  useBuiltinPluginPrefixes,
  useInstalledPluginPrefix,
  usePushedPluginLibrary,
} from "../src/index.js";
import { libraryHost, pluginPackage, skillFile, writeFiles } from "./helpers/plugin-packages.js";

describe("dev and builtin-prefix plugin library discovery", () => {
  let tmpRoot: string | null = null;
  const savedDevPlugins = process.env.PENGUIN_DEV_PLUGINS;

  afterEach(async () => {
    usePushedPluginLibrary(null);
    useInstalledPluginPrefix(null);
    useBuiltinPluginPrefixes([]);
    if (savedDevPlugins === undefined) delete process.env.PENGUIN_DEV_PLUGINS;
    else process.env.PENGUIN_DEV_PLUGINS = savedDevPlugins;
    vi.restoreAllMocks();
    if (tmpRoot !== null) await fs.rm(tmpRoot, { recursive: true, force: true });
    tmpRoot = null;
  });

  async function setupBaseHost(): Promise<string> {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-dev-library-"));
    const host = await libraryHost(path.join(tmpRoot, "host"), {
      "@penguinharness/shipped-demo": {
        ...pluginPackage(
          { name: "@penguinharness/shipped-demo", version: "1.0.0", description: "Shipped demo." },
          { skills: ["shipped-skill"] },
        ),
        "skills/shipped-skill/SKILL.md": skillFile(
          "shipped-skill",
          "2026.10.01.1",
          "From shipped host.\n",
        ),
      },
    });
    usePushedPluginLibrary(host);
    return tmpRoot;
  }

  it("discovers external plugins supplied via PENGUIN_DEV_PLUGINS with zero warnings and readable SKILL.md", async () => {
    const root = await setupBaseHost();
    const extA = path.join(root, "dev-ext-alpha");
    const extB = path.join(root, "dev-ext-beta");
    await writeFiles(extA, {
      ...pluginPackage(
        { name: "@penguinharness/ext-alpha", version: "0.2.0", description: "External alpha." },
        { skills: ["alpha-guide"] },
      ),
      "skills/alpha-guide/SKILL.md": skillFile(
        "alpha-guide",
        "2026.11.01.1",
        "Alpha collaboration steps.\n",
      ),
    });
    await writeFiles(extB, {
      ...pluginPackage(
        { name: "@penguinharness/ext-beta", version: "0.3.0", description: "External beta." },
        { skills: ["beta-guide"] },
      ),
      "skills/beta-guide/SKILL.md": skillFile("beta-guide", "2026.11.02.1", "Beta instructions.\n"),
    });

    process.env.PENGUIN_DEV_PLUGINS = [extA, extB].join(path.delimiter);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const plugins = loadLibraryPlugins();
    expect(plugins.map((p) => p.name)).toEqual(["ext-alpha", "ext-beta", "shipped-demo"]);
    expect(warn).not.toHaveBeenCalled();

    const found = libraryPlugin("ext-alpha");
    expect(found?.packageName).toBe("@penguinharness/ext-alpha");
    expect(found?.skills).toHaveLength(1);
    expect(found?.skills[0]?.content).toContain("Alpha collaboration steps.");

    const skill = librarySkill("beta-guide");
    expect(skill?.plugin.name).toBe("ext-beta");
    expect(skill?.skill.content).toContain("Beta instructions.");
  });

  it("discovers @penguinharness/* packages staged in builtin plugin prefixes with zero warnings", async () => {
    const root = await setupBaseHost();
    const builtinPrefix = path.join(root, "builtin-prefix");
    await writeFiles(path.join(builtinPrefix, "node_modules", "@penguinharness", "staged-ext"), {
      ...pluginPackage(
        { name: "@penguinharness/staged-ext", version: "0.4.0", description: "Staged external." },
        { skills: ["staged-guide"] },
      ),
      "skills/staged-guide/SKILL.md": skillFile(
        "staged-guide",
        "2026.11.03.1",
        "Staged skill body.\n",
      ),
    });

    delete process.env.PENGUIN_DEV_PLUGINS;
    useBuiltinPluginPrefixes([builtinPrefix]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const plugins = loadLibraryPlugins();
    expect(plugins.map((p) => p.name)).toEqual(["shipped-demo", "staged-ext"]);
    expect(warn).not.toHaveBeenCalled();

    const found = libraryPlugin("staged-ext");
    expect(found?.packageName).toBe("@penguinharness/staged-ext");
    expect(found?.skills[0]?.content).toContain("Staged skill body.");
  });

  it("deduplicates by plugin name while preserving shipped > installed > dev > builtin precedence", async () => {
    const root = await setupBaseHost();

    // Operator-installed plugin in <root>/plugins
    const installedPrefix = path.join(root, "installed-prefix");
    await writeFiles(installedPrefix, {
      "package.json": JSON.stringify({
        name: "penguin-plugins",
        private: true,
        dependencies: { "@penguinharness/op-ext": "1.0.0" },
      }),
    });
    await writeFiles(path.join(installedPrefix, "node_modules", "@penguinharness", "op-ext"), {
      ...pluginPackage(
        { name: "@penguinharness/op-ext", version: "1.0.0", description: "Installed copy." },
        { skills: ["op-skill"] },
      ),
      "skills/op-skill/SKILL.md": skillFile("op-skill", "2026.11.01.1", "From installed prefix.\n"),
    });

    // Dev copies attempting to shadow shipped, installed, and staged-shared
    const devShadowShipped = path.join(root, "dev-shipped");
    const devShadowInstalled = path.join(root, "dev-installed");
    const devShared = path.join(root, "dev-shared");
    await writeFiles(devShadowShipped, {
      ...pluginPackage(
        { name: "@penguinharness/shipped-demo", version: "9.9.9", description: "Dev override." },
        { skills: ["shipped-skill"] },
      ),
      "skills/shipped-skill/SKILL.md": skillFile("shipped-skill", "2026.12.01.1", "From dev.\n"),
    });
    await writeFiles(devShadowInstalled, {
      ...pluginPackage(
        { name: "@penguinharness/op-ext", version: "9.9.9", description: "Dev override." },
        { skills: ["op-skill"] },
      ),
      "skills/op-skill/SKILL.md": skillFile("op-skill", "2026.12.01.1", "From dev.\n"),
    });
    await writeFiles(devShared, {
      ...pluginPackage(
        { name: "@penguinharness/shared-ext", version: "2.0.0", description: "Dev live copy." },
        { skills: ["shared-skill"] },
      ),
      "skills/shared-skill/SKILL.md": skillFile(
        "shared-skill",
        "2026.12.01.1",
        "From live dev dir.\n",
      ),
    });

    // Staged builtin prefix containing copies of shipped, installed, and shared
    const builtinPrefix = path.join(root, "builtin-prefix");
    await writeFiles(path.join(builtinPrefix, "node_modules", "@penguinharness", "shipped-demo"), {
      ...pluginPackage(
        { name: "@penguinharness/shipped-demo", version: "8.8.8", description: "Staged copy." },
        { skills: ["shipped-skill"] },
      ),
      "skills/shipped-skill/SKILL.md": skillFile(
        "shipped-skill",
        "2026.12.01.1",
        "From staged prefix.\n",
      ),
    });
    await writeFiles(path.join(builtinPrefix, "node_modules", "@penguinharness", "shared-ext"), {
      ...pluginPackage(
        { name: "@penguinharness/shared-ext", version: "1.0.0", description: "Staged copy." },
        { skills: ["shared-skill"] },
      ),
      "skills/shared-skill/SKILL.md": skillFile(
        "shared-skill",
        "2026.11.01.1",
        "From staged prefix.\n",
      ),
    });

    useInstalledPluginPrefix(installedPrefix);
    useBuiltinPluginPrefixes([builtinPrefix]);
    process.env.PENGUIN_DEV_PLUGINS = [devShadowShipped, devShadowInstalled, devShared].join(
      path.delimiter,
    );

    const plugins = loadLibraryPlugins();
    expect(plugins.map((p) => p.name)).toEqual(["op-ext", "shared-ext", "shipped-demo"]);
    expect(libraryPlugin("shipped-demo")?.skills[0]?.content).toContain("From shipped host.");
    expect(libraryPlugin("op-ext")?.skills[0]?.content).toContain("From installed prefix.");
    expect(libraryPlugin("shared-ext")?.skills[0]?.content).toContain("From live dev dir.");
  });
});
