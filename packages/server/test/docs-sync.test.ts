import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import { hooksDir } from "@prismshadow/penguin-core";
import type { LibraryPlugin } from "@prismshadow/penguin-core";
import { syncHomeDocs } from "../src/services/docs-sync.js";

const tmpDirs: string[] = [];

function mkTmp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

function writeJson(file: string, data: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

function writeText(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, "utf8");
}

function createSampleBundle(): string {
  const bundle = mkTmp("penguin-docs-bundle-");
  writeJson(path.join(bundle, "bundle-meta.json"), {
    version: 1,
    gitSha: "abc1234",
    shortDate: "2026-12-04",
    hash: "deadbeef01234567",
  });
  writeJson(path.join(bundle, "guides", "nav.json"), {
    version: 1,
    sections: [
      {
        id: "start",
        titleEn: "Getting Started",
        titleZh: "开始使用",
        pages: [
          {
            slug: "introduction",
            titleEn: "Introduction",
            titleZh: "简介",
            descriptionEn: "What PenguinHarness is.",
            descriptionZh: "PenguinHarness 简介。",
          },
        ],
      },
    ],
  });
  writeText(
    path.join(bundle, "guides", "introduction.en.md"),
    "---\ntitle: Introduction\n---\nHello.\n",
  );
  writeText(path.join(bundle, "guides", "introduction.zh.md"), "---\ntitle: 简介\n---\n你好。\n");
  writeJson(path.join(bundle, "reference", "base-index.json"), {
    version: 1,
    git: { sha: "abc1234", date: "2026-12-04", shortDate: "2026-12-04", subject: "test" },
    kernelCount: 1,
    modules: [
      {
        name: "PlatformModule",
        slug: "platform",
        pkg: "@prismshadow/penguin-server",
        area: "server",
        file: "packages/server/src/platform.ts",
        line: 1,
        summary: "Root platform module.",
        relPath: "modules/platform.md",
        childCount: 0,
        provides: [],
      },
    ],
    ifaces: [
      {
        name: "Config",
        slug: "config",
        pkg: "@prismshadow/penguin-server",
        area: "server",
        file: "packages/server/src/hmr/capabilities.ts",
        line: 1,
        summary: "Process configuration.",
        relPath: "interfaces/config.md",
        memberCount: 1,
      },
    ],
    http: [
      {
        cls: "HealthRoutes",
        slug: "health-routes",
        pkg: "@prismshadow/penguin-server",
        file: "packages/server/src/http/routes/health.ts",
        line: 1,
        summary: "Health endpoint.",
        relPath: "apis/http/health-routes.md",
        prefixes: ["/api/health"],
        endpointCount: 1,
      },
    ],
    cli: [
      {
        name: "server",
        slug: "server",
        pkg: "@prismshadow/penguin-cli",
        file: "packages/cli/src/commands/server.ts",
        line: 1,
        brief: "Manage server.",
        relPath: "apis/cli/server.md",
        subcommandCount: 1,
      },
    ],
    slotContribs: {},
    slots: [
      {
        key: "HttpModule.routes",
        host: "HttpModule",
        pkg: "@prismshadow/penguin-server",
        area: "server",
        file: "packages/server/src/http/module.ts",
        line: 1,
        data: "RouteEntry",
        code: "Hono",
        summary: "HTTP route mount slot.",
        contributors: [],
      },
    ],
  });
  writeText(path.join(bundle, "reference", "base", "kernel", "index.md"), "# Kernel\n");
  writeText(path.join(bundle, "reference", "base", "modules", "platform.md"), "# PlatformModule\n");
  writeText(path.join(bundle, "reference", "base", "interfaces", "config.md"), "# Config\n");
  writeText(
    path.join(bundle, "reference", "base", "apis", "http", "health-routes.md"),
    "# HealthRoutes\n",
  );
  writeText(
    path.join(bundle, "reference", "base", "apis", "cli", "server.md"),
    "# penguin server\n",
  );

  // Built-in plugin: storage
  writeJson(path.join(bundle, "reference", "plugins", "storage", "plugin-index.json"), {
    version: 1,
    pkg: "@penguinharness/storage",
    slug: "storage",
    componentCount: 1,
    modules: [
      {
        name: "StorageModule",
        slug: "storage",
        pkg: "@penguinharness/storage",
        area: "plugin",
        file: "plugins/storage/src/server/module.ts",
        line: 10,
        summary: "Storage breakdown and cleanup module.",
        relPath: "plugins/storage/modules/storage.md",
        childCount: 0,
        provides: [],
      },
    ],
    ifaces: [],
    http: [
      {
        cls: "StorageModule",
        slug: "storage-module",
        pkg: "@penguinharness/storage",
        file: "plugins/storage/src/server/module.ts",
        line: 10,
        summary: "Storage HTTP routes.",
        relPath: "plugins/storage/apis/http/storage-module.md",
        prefixes: ["/api/storage"],
        endpointCount: 6,
      },
    ],
    cli: [
      {
        name: "storage",
        slug: "storage",
        pkg: "@penguinharness/storage",
        file: "plugins/storage/src/cli/index.ts",
        line: 1,
        brief: "Inspect and clean data root storage.",
        relPath: "plugins/storage/apis/cli/storage.md",
        subcommandCount: 2,
      },
    ],
    slotContribs: {
      "HttpModule.routes": [
        {
          name: "StorageModule",
          kind: "module",
          pkg: "@penguinharness/storage",
          relPath: "plugins/storage/modules/storage.md",
          count: 1,
          file: "plugins/storage/src/server/module.ts",
          line: 10,
        },
      ],
    },
  });
  writeText(
    path.join(bundle, "reference", "plugins", "storage", "index.md"),
    "# Plugin: `@penguinharness/storage`\n\nStorage management plugin.\n",
  );
  writeText(
    path.join(bundle, "reference", "plugins", "storage", "modules", "storage.md"),
    "# StorageModule\n",
  );
  writeText(
    path.join(bundle, "reference", "plugins", "storage", "apis", "http", "storage-module.md"),
    "# StorageModule (HTTP API)\n",
  );
  writeText(
    path.join(bundle, "reference", "plugins", "storage", "apis", "cli", "storage.md"),
    "# `penguin storage`\n",
  );

  // Built-in plugin: goal (hook-only library plugin)
  writeJson(path.join(bundle, "reference", "plugins", "goal", "plugin-index.json"), {
    version: 1,
    pkg: "@penguinharness/goal",
    slug: "goal",
    componentCount: 1,
    modules: [],
    ifaces: [],
    http: [],
    cli: [],
    slotContribs: {},
  });
  writeText(
    path.join(bundle, "reference", "plugins", "goal", "index.md"),
    "# Plugin: `@penguinharness/goal`\n\nGoal mode stop hook.\n",
  );

  return bundle;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
  }
});

describe("syncHomeDocs", () => {
  it("materializes guides + base reference, hot-updates on plugin activation/deactivation, and preserves user files", async () => {
    const bundleDir = createSampleBundle();
    const root = mkTmp("penguin-home-");
    const docsDir = path.join(root, "docs");

    const library = {
      list: (): LibraryPlugin[] => [
        {
          name: "goal",
          packageName: "@penguinharness/goal",
          description: "Goal mode stop hook.",
          version: "0.2.20",
          preinstall: false,
          defaultInstall: false,
          skills: [],
          hooks: [{ id: "goal.hooks", version: "1", path: "hooks" }],
        } as unknown as LibraryPlugin,
      ],
    };

    // 1. Cold start with 0 active plugins
    const emptyHost = new PluginHost();
    const r1 = await syncHomeDocs({ root, bundleDir, host: emptyHost, library });
    expect(r1.updated).toBe(true);
    expect(r1.activePlugins).toEqual([]);
    expect(fs.existsSync(path.join(docsDir, "index.md"))).toBe(true);
    expect(fs.existsSync(path.join(docsDir, "guides", "introduction.en.md"))).toBe(true);
    expect(fs.existsSync(path.join(docsDir, "reference", "kernel", "index.md"))).toBe(true);
    expect(fs.existsSync(path.join(docsDir, "reference", "plugins", "storage", "index.md"))).toBe(
      false,
    );

    // Add a user-created file that must never be deleted by hot-update pruning
    const userNote = path.join(docsDir, "my-custom-notes.md");
    writeText(userNote, "# My Notes\n");

    // 2. Idempotent re-sync short-circuits
    const r2 = await syncHomeDocs({ root, bundleDir, host: emptyHost, library });
    expect(r2.updated).toBe(false);

    // 3. Activate server module plugin (@penguinharness/storage) + agent hook plugin (@penguinharness/goal) + external plugin (@acme/custom)
    const activeHost = new PluginHost();
    activeHost.use({
      specifier: "@penguinharness/storage",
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
            contributes: {
              "HttpModule.routes": [{ id: "acme.routes", prefix: "/api/acme", auth: "user" }],
            },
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
    // Install goal hook on default_project/default_agent
    writeJson(path.join(hooksDir(root, "default_project", "default_agent"), "goal", "hooks.json"), {
      name: "goal",
      version: "1",
      stop: [],
    });

    const r3 = await syncHomeDocs({ root, bundleDir, host: activeHost, library });
    expect(r3.updated).toBe(true);
    expect(r3.activePlugins).toEqual([
      "@acme/custom",
      "@penguinharness/goal",
      "@penguinharness/storage",
    ]);

    // Prebuilt AST docs copied + runtime status appended
    const storageOverview = fs.readFileSync(
      path.join(docsDir, "reference", "plugins", "storage", "index.md"),
      "utf8",
    );
    expect(storageOverview).toContain("Active Runtime Status");
    expect(storageOverview).toContain("server modules");
    expect(
      fs.existsSync(path.join(docsDir, "reference", "plugins", "storage", "modules", "storage.md")),
    ).toBe(true);

    // Goal hook plugin synced with agent attribution
    const goalOverview = fs.readFileSync(
      path.join(docsDir, "reference", "plugins", "goal", "index.md"),
      "utf8",
    );
    expect(goalOverview).toContain("default_project/default_agent");
    expect(goalOverview).toContain("hooks");

    // External plugin synthesized from manifest + ifaces.json
    const acmeOverview = fs.readFileSync(
      path.join(docsDir, "reference", "plugins", "acme-custom", "index.md"),
      "utf8",
    );
    expect(acmeOverview).toContain("AcmeModule");
    expect(acmeOverview).toContain("AcmeApi");
    expect(acmeOverview).toContain("ping()");

    // Dynamic indexes include active plugins
    expect(
      fs.readFileSync(path.join(docsDir, "reference", "modules", "index.md"), "utf8"),
    ).toContain("StorageModule");
    expect(fs.readFileSync(path.join(docsDir, "reference", "apis", "index.md"), "utf8")).toContain(
      "/api/acme",
    );
    expect(fs.readFileSync(path.join(docsDir, "reference", "contributions.md"), "utf8")).toContain(
      "StorageModule",
    );

    // 4. Deactivate storage & custom plugins -> stale plugin files pruned, user file preserved
    const r4 = await syncHomeDocs({ root, bundleDir, host: emptyHost, library });
    expect(r4.updated).toBe(true);
    expect(r4.activePlugins).toEqual(["@penguinharness/goal"]);
    expect(fs.existsSync(path.join(docsDir, "reference", "plugins", "storage"))).toBe(false);
    expect(fs.existsSync(path.join(docsDir, "reference", "plugins", "acme-custom"))).toBe(false);
    expect(fs.existsSync(path.join(docsDir, "reference", "plugins", "goal", "index.md"))).toBe(
      true,
    );
    expect(
      fs.readFileSync(path.join(docsDir, "reference", "modules", "index.md"), "utf8"),
    ).not.toContain("StorageModule");
    expect(fs.existsSync(userNote)).toBe(true);
  });

  it("refuses to write into a symlinked docs directory", async () => {
    const bundleDir = createSampleBundle();
    const root = mkTmp("penguin-home-sym-");
    const outside = mkTmp("penguin-outside-");
    fs.symlinkSync(outside, path.join(root, "docs"));

    await expect(
      syncHomeDocs({ root, bundleDir, host: new PluginHost(), library: { list: () => [] } }),
    ).rejects.toThrow(/symlink/i);
  });
});
