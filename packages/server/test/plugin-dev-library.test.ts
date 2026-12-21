import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ClassCtx } from "@prismshadow/penguin-core/kernel";
import {
  PluginLibraryModule,
  configurePluginLibraryHost,
} from "@prismshadow/penguin-library-plugin/library-module";
import { serverPackageDir } from "../src/plugin/library-host.js";

function skillMd(name: string, body: string): string {
  return `---\nname: ${name}\ndescription: Demo ${name}.\nversion: 2026.11.01.1\n---\n\n${body}`;
}

async function writeExternalPlugin(
  dir: string,
  packageName: string,
  pluginKey: string,
  skillName: string,
  skillBody: string,
): Promise<void> {
  const ifaces = {
    ifaces: {
      [`${packageName}#ExternalDemoPlugin`]: { name: "ExternalDemoPlugin", methods: {}, slots: {} },
    },
    types: {},
    modules: {
      ExternalDemoPlugin: {
        name: "ExternalDemoPlugin",
        kind: "component",
        requires: {},
        provides: { ExternalDemoPlugin: `${packageName}#ExternalDemoPlugin` },
        contributes: {
          "PluginLibraryModule.skills": [
            {
              id: `${pluginKey}.skill.${skillName}`,
              name: skillName,
              path: `skills/${skillName}`,
            },
          ],
        },
        children: [],
      },
    },
    plugin: { modules: ["ExternalDemoPlugin"], replaces: [] },
  };
  await fs.mkdir(path.join(dir, "skills", skillName), { recursive: true });
  await fs.writeFile(
    path.join(dir, "package.json"),
    JSON.stringify({
      name: packageName,
      version: "0.1.0",
      description: `External plugin ${pluginKey}.`,
    }),
  );
  await fs.writeFile(path.join(dir, "ifaces.json"), JSON.stringify(ifaces));
  await fs.writeFile(
    path.join(dir, "skills", skillName, "SKILL.md"),
    skillMd(skillName, skillBody),
  );
}

function skillCtx(pluginKey: string, skillName: string): ClassCtx {
  return {
    contributions: {
      skills: [
        {
          id: `${pluginKey}.skill.${skillName}`,
          from: "ExternalDemoPlugin",
          value: { name: skillName, path: `skills/${skillName}` },
        },
      ],
    },
  } as unknown as ClassCtx;
}

describe("PluginLibraryModule discovery for external dev and staged builtin plugins", () => {
  let tmpRoot: string | null = null;
  const savedDevPlugins = process.env.PENGUIN_DEV_PLUGINS;

  afterEach(async () => {
    configurePluginLibraryHost({
      pushed: null,
      host: serverPackageDir(),
      installedPrefix: null,
      builtinPrefixes: [],
    });
    if (savedDevPlugins === undefined) delete process.env.PENGUIN_DEV_PLUGINS;
    else process.env.PENGUIN_DEV_PLUGINS = savedDevPlugins;
    vi.restoreAllMocks();
    if (tmpRoot !== null) await fs.rm(tmpRoot, { recursive: true, force: true });
    tmpRoot = null;
  });

  async function createEmptyHost(): Promise<{ root: string; host: string }> {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-server-dev-library-"));
    const host = path.join(tmpRoot, "host");
    await fs.mkdir(host, { recursive: true });
    await fs.writeFile(
      path.join(host, "package.json"),
      JSON.stringify({ name: "test-empty-host", private: true }),
    );
    return { root: tmpRoot, host };
  }

  it("discovers an external plugin from PENGUIN_DEV_PLUGINS with zero warnings and readable SKILL.md", async () => {
    const { root, host } = await createEmptyHost();
    const extDir = path.join(root, "ext-collab");
    await writeExternalPlugin(
      extDir,
      "@penguinharness/ext-collab",
      "ext-collab",
      "collaboration",
      "Collaborate using structured handoffs.\n",
    );

    process.env.PENGUIN_DEV_PLUGINS = extDir;
    configurePluginLibraryHost({
      pushed: null,
      host,
      installedPrefix: null,
      builtinPrefixes: [],
    });

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const mod = new PluginLibraryModule();
    mod.setup(skillCtx("ext-collab", "collaboration"));

    expect(warn).not.toHaveBeenCalled();
    const plugin = mod.library.get("ext-collab");
    expect(plugin?.packageName).toBe("@penguinharness/ext-collab");
    expect(plugin?.skills).toHaveLength(1);
    expect(plugin?.skills[0]?.name).toBe("collaboration");
    expect(plugin?.skills[0]?.content).toContain("Collaborate using structured handoffs.");
  });

  it("discovers an external @penguinharness/* plugin staged in a builtin plugin prefix with zero warnings", async () => {
    const { root, host } = await createEmptyHost();
    const builtinPrefix = path.join(root, "builtin-plugins");
    const stagedDir = path.join(builtinPrefix, "node_modules", "@penguinharness", "ext-staged");
    await writeExternalPlugin(
      stagedDir,
      "@penguinharness/ext-staged",
      "ext-staged",
      "playbook",
      "Follow the staged playbook.\n",
    );

    delete process.env.PENGUIN_DEV_PLUGINS;
    configurePluginLibraryHost({
      pushed: null,
      host,
      installedPrefix: null,
      builtinPrefixes: [builtinPrefix],
    });

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const mod = new PluginLibraryModule();
    mod.setup(skillCtx("ext-staged", "playbook"));

    expect(warn).not.toHaveBeenCalled();
    const plugin = mod.library.get("ext-staged");
    expect(plugin?.packageName).toBe("@penguinharness/ext-staged");
    expect(plugin?.skills).toHaveLength(1);
    expect(plugin?.skills[0]?.name).toBe("playbook");
    expect(plugin?.skills[0]?.content).toContain("Follow the staged playbook.");
  });
});
