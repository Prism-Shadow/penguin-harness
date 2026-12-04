import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { hooksDir } from "@prismshadow/penguin-core";
import type { LibraryPlugin } from "@prismshadow/penguin-core";
import { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import { syncHomeDocs } from "../src/services/docs-sync.js";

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

function createFixtureBundle(): string {
  const b = mkTmp("penguin-docs-bundle-");
  write(path.join(b, "bundle-meta.json"), {
    version: 1,
    gitSha: "abc1234",
    shortDate: "2026-12-04",
    hash: "deadbeef01234567",
  });
  write(path.join(b, "guides", "nav.json"), {
    version: 1,
    sections: [
      {
        id: "start",
        titleEn: "Start",
        titleZh: "开始",
        pages: [{ slug: "intro", titleEn: "Intro", titleZh: "简介", descriptionEn: "Overview." }],
      },
    ],
  });
  write(path.join(b, "guides", "intro.en.md"), "# Intro\n");
  write(path.join(b, "guides", "intro.zh.md"), "# 简介\n");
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

  write(path.join(b, "reference", "plugins", "storage", "plugin-index.json"), {
    version: 1,
    pkg: "@penguinharness/storage",
    slug: "storage",
    componentCount: 1,
    modules: [
      {
        name: "StorageModule",
        pkg: "@penguinharness/storage",
        area: "plugin",
        summary: "Storage.",
        relPath: "plugins/storage/modules/storage.md",
      },
    ],
    ifaces: [],
    http: [
      {
        cls: "StorageModule",
        pkg: "@penguinharness/storage",
        prefixes: ["/api/me/storage"],
        endpointCount: 6,
        summary: "Storage API.",
        relPath: "plugins/storage/apis/http/storage.md",
      },
    ],
    cli: [
      {
        name: "storage",
        pkg: "@penguinharness/storage",
        subcommandCount: 2,
        brief: "Storage CLI.",
        relPath: "plugins/storage/apis/cli/storage.md",
      },
    ],
    slotContribs: {
      "HttpModule.routes": [
        {
          name: "StorageModule",
          pkg: "@penguinharness/storage",
          relPath: "plugins/storage/modules/storage.md",
          count: 1,
        },
      ],
    },
  });
  write(
    path.join(b, "reference", "plugins", "storage", "index.md"),
    "# Plugin: `@penguinharness/storage`\n",
  );
  write(
    path.join(b, "reference", "plugins", "storage", "modules", "storage.md"),
    "# StorageModule\n",
  );
  write(
    path.join(b, "reference", "plugins", "storage", "apis", "http", "storage.md"),
    "# Storage HTTP\n",
  );
  write(
    path.join(b, "reference", "plugins", "storage", "apis", "cli", "storage.md"),
    "# Storage CLI\n",
  );

  write(path.join(b, "reference", "plugins", "goal", "plugin-index.json"), {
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
  write(
    path.join(b, "reference", "plugins", "goal", "index.md"),
    "# Plugin: `@penguinharness/goal`\n",
  );
  return b;
}

afterEach(() => {
  while (tmpDirs.length > 0) fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
});

describe("syncHomeDocs", () => {
  it("materializes guides + base reference, preserves canonical slot anchors, hot-updates active plugins, and keeps user files", async () => {
    const bundleDir = createFixtureBundle();
    const root = mkTmp("penguin-home-");
    const docsDir = path.join(root, "docs");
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
        },
      ],
    };

    const emptyHost = new PluginHost();
    const r1 = await syncHomeDocs({ root, bundleDir, host: emptyHost, library });
    expect(r1.updated).toBe(true);
    expect(r1.activePlugins).toEqual([]);
    expect(fs.readFileSync(path.join(docsDir, "reference", "contributions.md"), "utf8")).toContain(
      '<a id="http-module-routes"></a>',
    );
    expect(fs.existsSync(path.join(docsDir, "reference", "plugins", "storage"))).toBe(false);

    // Fingerprint hit -> no-op
    expect((await syncHomeDocs({ root, bundleDir, host: emptyHost, library })).updated).toBe(false);

    const userNote = path.join(docsDir, "user-notes.md");
    write(userNote, "# Keep me\n");

    // Activate module plugin, external plugin, and agent hook plugin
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
            contributes: { "HttpModule.routes": [{ id: "acme", prefix: "/api/acme" }] },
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

    const r2 = await syncHomeDocs({ root, bundleDir, host: activeHost, library });
    expect(r2.updated).toBe(true);
    expect(r2.activePlugins).toEqual([
      "@acme/custom",
      "@penguinharness/goal",
      "@penguinharness/storage",
    ]);
    expect(
      fs.readFileSync(path.join(docsDir, "reference", "plugins", "storage", "index.md"), "utf8"),
    ).toContain("server modules");
    expect(
      fs.readFileSync(path.join(docsDir, "reference", "plugins", "goal", "index.md"), "utf8"),
    ).toContain("default_project/default_agent");
    expect(
      fs.readFileSync(
        path.join(docsDir, "reference", "plugins", "acme-custom", "index.md"),
        "utf8",
      ),
    ).toContain("ping()");
    expect(fs.readFileSync(path.join(docsDir, "reference", "contributions.md"), "utf8")).toContain(
      "StorageModule",
    );

    // Deactivate server module plugins -> pruned cleanly while user file & goal hook remain
    const r3 = await syncHomeDocs({ root, bundleDir, host: emptyHost, library });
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
    const bundleDir = createFixtureBundle();
    const root = mkTmp("penguin-home-sym-");
    fs.symlinkSync(mkTmp("penguin-outside-"), path.join(root, "docs"));
    await expect(
      syncHomeDocs({ root, bundleDir, host: new PluginHost(), library: { list: () => [] } }),
    ).rejects.toThrow(/symlink/i);
  });
});
