import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { hooksDir } from "@prismshadow/penguin-core";
import type { LibraryPlugin } from "@prismshadow/penguin-core";
import { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import { docsSyncSettled, pluginSlugOf, syncHomeDocs } from "../src/index.js";

const tmpDirs: string[] = [];
const mkTmp = (p: string) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), p));
  tmpDirs.push(d);
  return d;
};
const write = (file: string, content: string | object) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    typeof content === "string" ? content : `${JSON.stringify(content)}\n`,
    "utf8",
  );
};

function createBaseBundle(): string {
  const b = mkTmp("penguin-docs-base-");
  write(path.join(b, "bundle-meta.json"), {
    version: 1,
    gitSha: "abc1234",
    shortDate: "2026-12-04",
    hash: "basehash01234567",
  });
  write(path.join(b, "guides", "nav.json"), {
    version: 1,
    sections: [
      {
        id: "start",
        title: "Start",
        pages: [{ slug: "intro", title: "Intro", description: "Overview." }],
      },
    ],
  });
  write(path.join(b, "guides", "intro.md"), "# Intro\n");
  write(path.join(b, "reference", "base-index.json"), {
    version: 1,
    git: { sha: "abc1234", shortDate: "2026-12-04" },
    kernelCount: 1,
    modules: [
      {
        name: "PlatformModule",
        pkg: "@prismshadow/penguin-server",
        area: "server",
        summary: "Root.",
        relPath: "modules/platform.md",
      },
    ],
    ifaces: [
      {
        name: "Config",
        pkg: "@prismshadow/penguin-server",
        area: "server",
        memberCount: 1,
        summary: "Config.",
        relPath: "interfaces/config.md",
      },
    ],
    http: [
      {
        cls: "HealthRoutes",
        pkg: "@prismshadow/penguin-server",
        prefixes: ["/api/health"],
        endpointCount: 1,
        summary: "Health.",
        relPath: "apis/http/health.md",
      },
    ],
    cli: [
      {
        name: "server",
        pkg: "@prismshadow/penguin-cli",
        subcommandCount: 1,
        brief: "Server CLI.",
        relPath: "apis/cli/server.md",
      },
    ],
    slots: [
      {
        key: "HttpModule.routes",
        anchor: "http-module-routes",
        host: "HttpModule",
        pkg: "@prismshadow/penguin-server",
        file: "http.ts",
        line: 1,
        data: "RouteEntry",
        code: "Hono",
        summary: "Routes slot.",
        contributors: [],
      },
    ],
  });
  write(path.join(b, "reference", "base", "kernel", "index.md"), "# Kernel\n");
  write(path.join(b, "reference", "base", "modules", "platform.md"), "# PlatformModule\n");
  write(path.join(b, "reference", "base", "interfaces", "config.md"), "# Config\n");
  write(path.join(b, "reference", "base", "apis", "http", "health.md"), "# HealthRoutes\n");
  write(path.join(b, "reference", "base", "apis", "cli", "server.md"), "# server\n");
  return b;
}

function createPluginPackageWithDocs(
  name: string,
  pkg: string,
): { pkgDir: string; entryFile: string; docsDir: string } {
  const pkgDir = mkTmp(`penguin-plugin-${name}-`);
  write(path.join(pkgDir, "package.json"), {
    name: pkg,
    version: "0.2.20",
    description: `${name} plugin.`,
  });
  const entryFile = path.join(pkgDir, "dist", "index.js");
  write(entryFile, "export default {};\n");
  const docsDir = path.join(pkgDir, "docs");
  write(path.join(docsDir, "plugin-index.json"), {
    version: 1,
    pkg,
    slug: name,
    componentCount: 1,
    modules: [
      {
        name: `${name}Module`,
        pkg,
        area: "plugin",
        summary: `${name} module.`,
        relPath: `plugins/${name}/modules/${name}.md`,
      },
    ],
    ifaces: [],
    http: [
      {
        cls: `${name}Routes`,
        pkg,
        prefixes: [`/api/${name}`],
        endpointCount: 2,
        summary: `${name} API.`,
        relPath: `plugins/${name}/apis/http/${name}.md`,
      },
    ],
    cli: [],
    workbenches: [
      {
        name: `${name}-wb`,
        pkg,
        title: `${name} Studio`,
        version: "2026.12.04.1",
        appCenter: true,
        tabCount: 1,
        summary: `${name} workbench.`,
        relPath: `plugins/${name}/workbenches/${name}-wb.md`,
      },
    ],
    slotContribs: {
      "HttpModule.routes": [
        { name: `${name}Module`, pkg, relPath: `plugins/${name}/modules/${name}.md`, count: 1 },
      ],
    },
  });
  write(
    path.join(docsDir, "index.md"),
    `# Plugin: \`${pkg}\`\n\nGenerated via penguin-gen-docs.\n`,
  );
  write(path.join(docsDir, "modules", `${name}.md`), `# ${name}Module\n`);
  write(path.join(docsDir, "apis", "http", `${name}.md`), `# ${name}Routes\n`);
  write(path.join(docsDir, "workbenches", `${name}-wb.md`), `# Workbench: ${name} Studio\n`);
  return { pkgDir, entryFile, docsDir };
}

afterEach(() => {
  while (tmpDirs.length > 0) fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
});

describe("syncHomeDocs (library/docs)", () => {
  it("collects plugin docs via DocsModule.entries and PluginLibraryModule.docs contributions, hot-updates, and preserves user files", async () => {
    const bundleDir = createBaseBundle();
    const root = mkTmp("penguin-home-");
    const docsDir = path.join(root, "docs");

    const storagePkg = createPluginPackageWithDocs("storage", "@penguinharness/storage");
    const goalPkg = createPluginPackageWithDocs("goal", "@penguinharness/goal");

    const library = {
      list: (): LibraryPlugin[] => [
        {
          name: "goal",
          packageName: "@penguinharness/goal",
          description: "Goal stop hook.",
          version: "0.2.20",
          preinstall: false,
          defaultInstall: false,
          skills: [],
          mcpServers: [],
          modules: false,
          docsDir: goalPkg.docsDir,
        },
      ],
    };

    // 1. Cold start with 0 active plugins
    const emptyHost = new PluginHost();
    const r1 = await syncHomeDocs({ root, bundleDir, host: emptyHost, library });
    expect(r1.updated).toBe(true);
    expect(r1.activePlugins).toEqual([]);
    expect(fs.readFileSync(path.join(docsDir, "reference", "contributions.md"), "utf8")).toContain(
      '<a id="http-module-routes"></a>',
    );
    expect((await syncHomeDocs({ root, bundleDir, host: emptyHost, library })).updated).toBe(false);

    const userNote = path.join(docsDir, "user-notes.md");
    write(userNote, "# Keep me\n");

    // 2. Activate storage via DocsModule.entries slot, goal via PluginLibraryModule.docs (agent hook), and legacy @acme/custom without docs/
    const activeHost = new PluginHost();
    activeHost.use({
      specifier: "@penguinharness/storage",
      file: storagePkg.entryFile,
      modules: [
        {
          manifest: {
            name: "StorageModule",
            requires: {},
            provides: {},
            contributes: {},
            children: [],
          },
          create: () => ({ api: {} }),
        },
      ],
      replaces: [],
    });
    activeHost.use({
      specifier: "@acme/custom",
      modules: [
        {
          manifest: {
            name: "AcmeModule",
            requires: {},
            provides: { AcmeApi: "@acme/custom#AcmeApi" },
            contributes: {},
            children: [],
          },
          create: () => ({ api: {} }),
        },
      ],
      replaces: [],
      ifaces: {
        ifaces: {
          "@acme/custom#AcmeApi": {
            name: "AcmeApi",
            methods: { ping: { params: [], returns: { data: "string" } } },
            slots: {},
          },
        },
        types: {},
      },
    });
    write(path.join(hooksDir(root, "default_project", "default_agent"), "goal", "hooks.json"), {
      name: "goal",
      version: "1",
      stop: [],
    });

    const r2 = await syncHomeDocs({
      root,
      bundleDir,
      host: activeHost,
      library,
      contributed: [{ id: "storage.docs", from: "StorageModule", data: { path: "docs" } }],
    });
    expect(r2.updated).toBe(true);
    expect(r2.activePlugins).toEqual([
      "@acme/custom",
      "@penguinharness/goal",
      "@penguinharness/storage",
    ]);
    expect(
      fs.readFileSync(path.join(docsDir, "reference", "plugins", "storage", "index.md"), "utf8"),
    ).toContain("Generated via penguin-gen-docs.");
    expect(
      fs.readFileSync(path.join(docsDir, "reference", "plugins", "goal", "index.md"), "utf8"),
    ).toContain("default_project/default_agent");
    expect(
      fs.readFileSync(
        path.join(docsDir, "reference", "plugins", pluginSlugOf("@acme/custom"), "index.md"),
        "utf8",
      ),
    ).toContain("AcmeModule");
    // Ensure distinct npm scopes & reserved bundle names never collide
    expect(pluginSlugOf("@penguinharness/browser-automation")).not.toBe(
      pluginSlugOf("@browser/automation"),
    );
    expect(pluginSlugOf("@penguinharness/browser-automation")).not.toBe(
      pluginSlugOf("browser-automation"),
    );
    expect(pluginSlugOf("@penguinharness/index.md")).not.toBe("index.md");
    expect(pluginSlugOf("@example/demo")).not.toBe(pluginSlugOf("@example/demo."));
    // Deleting a managed page is healed on the next sync even when inputs are unchanged
    const healedPath = path.join(docsDir, "reference", "modules", "index.md");
    fs.unlinkSync(healedPath);
    const healed = await syncHomeDocs({
      root,
      bundleDir,
      host: activeHost,
      library,
      contributed: [{ id: "storage.docs", from: "StorageModule", data: { path: "docs" } }],
    });
    expect(healed.updated).toBe(true);
    expect(fs.existsSync(healedPath)).toBe(true);
    expect(fs.readFileSync(path.join(docsDir, "reference", "contributions.md"), "utf8")).toContain(
      "storageModule",
    );
    expect(
      fs.readFileSync(path.join(docsDir, "reference", "workbenches", "index.md"), "utf8"),
    ).toContain("storage-wb");
    expect(
      fs.existsSync(
        path.join(docsDir, "reference", "plugins", "storage", "workbenches", "storage-wb.md"),
      ),
    ).toBe(true);

    // 3. Deactivate server module plugins -> pruned cleanly while goal & user file remain
    const r3 = await syncHomeDocs({ root, bundleDir, host: emptyHost, library, contributed: [] });
    expect(r3.updated).toBe(true);
    expect(r3.activePlugins).toEqual(["@penguinharness/goal"]);
    expect(fs.existsSync(path.join(docsDir, "reference", "plugins", "storage"))).toBe(false);
    expect(fs.existsSync(path.join(docsDir, "reference", "plugins", "acme-custom"))).toBe(false);
    expect(fs.existsSync(path.join(docsDir, "reference", "plugins", "goal", "index.md"))).toBe(
      true,
    );
    expect(fs.existsSync(userNote)).toBe(true);
  });

  it("refuses to write into a symlinked docs directory", async () => {
    const bundleDir = createBaseBundle();
    const root = mkTmp("penguin-home-sym-");
    fs.symlinkSync(
      mkTmp("penguin-outside-"),
      path.join(root, "docs"),
      process.platform === "win32" ? "junction" : "dir",
    );
    await expect(
      syncHomeDocs({ root, bundleDir, host: new PluginHost(), library: { list: () => [] } }),
    ).rejects.toThrow(/symlink/i);
  });
});

describe("a docs sync whose owner is disposed while it runs", () => {
  const filesUnder = (dir: string): string[] =>
    fs.existsSync(dir)
      ? fs
          .readdirSync(dir, { recursive: true, withFileTypes: true })
          .filter((entry) => entry.isFile())
          .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)))
      : [];

  function bundleWithManyPages(): string {
    const bundleDir = createBaseBundle();
    for (let i = 0; i < 50; i++) {
      write(path.join(bundleDir, "reference", "base", "interfaces", `iface-${i}.md`), `# ${i}\n`);
    }
    return bundleDir;
  }

  it("stops before its next file and leaves no marker, so the next sync writes the whole tree", async () => {
    const bundleDir = bundleWithManyPages();
    const root = mkTmp("penguin-home-disposed-");
    // The owner goes away after the sync has started writing: a few checks pass, then every
    // later one reports disposed.
    let checks = 0;
    const result = await syncHomeDocs({
      root,
      bundleDir,
      host: new PluginHost(),
      library: { list: () => [] },
      isDisposed: () => ++checks > 5,
    });

    expect(result).toMatchObject({ updated: false, skippedReason: "disposed" });
    const docsDir = path.join(root, "docs");
    const landed = filesUnder(docsDir);
    expect(landed.length).toBeGreaterThan(0);
    expect(landed.length).toBeLessThan(50);
    expect(landed).not.toContain(".penguin-docs-managed.json");

    const next = await syncHomeDocs({
      root,
      bundleDir,
      host: new PluginHost(),
      library: { list: () => [] },
    });
    expect(next.updated).toBe(true);
    expect(fs.existsSync(path.join(docsDir, ".penguin-docs-managed.json"))).toBe(true);
    expect(fs.existsSync(path.join(docsDir, "reference", "interfaces", "iface-49.md"))).toBe(true);
  });

  it("is awaited by docsSyncSettled, after which nothing more is written and the root can be removed", async () => {
    const bundleDir = bundleWithManyPages();
    const root = mkTmp("penguin-home-settled-");
    let checks = 0;
    let finished = false;
    const sync = syncHomeDocs({
      root,
      bundleDir,
      host: new PluginHost(),
      library: { list: () => [] },
      isDisposed: () => ++checks > 5,
    }).then((result) => {
      finished = true;
      return result;
    });

    await docsSyncSettled(root);
    expect(finished).toBe(true);
    await expect(sync).resolves.toMatchObject({ skippedReason: "disposed" });
    const landed = filesUnder(path.join(root, "docs"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(filesUnder(path.join(root, "docs"))).toEqual(landed);
    fs.rmSync(root, { recursive: true });
    expect(fs.existsSync(root)).toBe(false);
  });

  it("resolves at once for a root no sync has touched", async () => {
    await expect(docsSyncSettled(mkTmp("penguin-home-idle-"))).resolves.toBeUndefined();
  });
});
