import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { IndexDocumentEntry } from "@prismshadow/penguin-core/plugin-index";
import {
  allowedOriginsOf,
  AssetIntegrityError,
  canonicalSha512Digest,
  fetchVerifiedAsset,
  verifyAssetIntegrity,
} from "@prismshadow/penguin-library-plugin/asset-verify";
import {
  FeatureResolveError,
  filterMarketEntries,
  resolvePluginInstallPlan,
} from "@prismshadow/penguin-library-plugin/feature-resolve";
import { httpPluginRegistry } from "@prismshadow/penguin-library-plugin/registry";
import { vetPluginDirectory } from "@prismshadow/penguin-library-plugin/vet";
import { parsePluginArchive } from "@prismshadow/penguin-library-plugin/plugin-archive";
import { strToU8, zipSync } from "fflate";
import { fakeFetch, jsonResponse } from "./fixtures/fetch.js";
import { integrityOf } from "./fixtures/npm-tarball.js";

const roots: string[] = [];
const tempDir = async (prefix = "penguin-feat-") => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  roots.push(dir);
  return dir;
};

afterAll(async () => {
  await Promise.all(roots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

const utf8 = (text: string) => new Uint8Array(Buffer.from(text, "utf8"));

const INDEX_ORIGIN = "https://index.example";
const RELEASE_ORIGIN = "https://github.com/Prism-Shadow/penguin-harness-plugins/releases/download";

interface TestFixture {
  entries: IndexDocumentEntry[];
  routes: Map<string, () => Response>;
  facadeIfacesBytes: Uint8Array;
}

function buildFixture(): TestFixture {
  const facadeIfacesObj = {
    ifaces: {},
    types: {},
    modules: {
      AgentStateGixModule: {
        name: "AgentStateGixModule",
        requires: {},
        provides: {},
        contributes: {},
        children: [],
      },
    },
    plugin: {
      modules: ["AgentStateGixModule"],
      replaces: [],
    },
    features: {
      telemetry: { kind: "additive", default: false, title: "Optional metrics reporter" },
    },
    byFeature: ["target"],
    deps: [
      {
        package: "@prismshadow/penguin-plugin-agent-state-gix-linux-x64-gnu",
        version: "=0.1.0",
        when: "target:linux-x64",
      },
      {
        package: "@prismshadow/penguin-plugin-agent-state-gix-linux-x64-musl",
        version: "=0.1.0",
        when: "target:x86_64-unknown-linux-musl",
      },
      {
        package: "@prismshadow/penguin-plugin-agent-state-gix-darwin-arm64",
        version: "=0.1.0",
        when: "target:aarch64-apple-darwin",
      },
      {
        package: "@prismshadow/penguin-plugin-telemetry",
        version: "=0.1.0",
        when: "telemetry",
      },
    ],
  };
  const facadeIfacesBytes = utf8(JSON.stringify(facadeIfacesObj));
  const dummyTar = utf8("dummy-tarball");

  const entries: IndexDocumentEntry[] = [
    {
      name: "@prismshadow/penguin-plugin-agent-state-gix",
      version: "0.1.0",
      description: "High-performance Git backend for Agent State.",
      authors: ["Prism-Shadow"],
      license: "Apache-2.0",
      ifaces: "assets/@prismshadow/penguin-plugin-agent-state-gix/0.1.0/ifaces.json",
      ifacesIntegrity: integrityOf(facadeIfacesBytes),
      integrity: integrityOf(dummyTar),
      channels: [{ kind: "github", url: `${RELEASE_ORIGIN}/v0.1.0/agent-state-gix-0.1.0.tgz` }],
    },
    {
      name: "@prismshadow/penguin-plugin-agent-state-gix-linux-x64-gnu",
      version: "0.1.0",
      description: "Native Linux x64 (glibc) binding for git-backed agent state.",
      authors: ["Prism-Shadow"],
      license: "Apache-2.0",
      keywords: ["internal", "target:x86_64-unknown-linux-gnu"],
      integrity: integrityOf(dummyTar),
      channels: [
        { kind: "github", url: `${RELEASE_ORIGIN}/v0.1.0/agent-state-gix-linux-x64-gnu-0.1.0.tgz` },
      ],
    },
    {
      name: "@prismshadow/penguin-plugin-agent-state-gix-linux-x64-musl",
      version: "0.1.0",
      description: "Native Linux x64 (musl) binding for git-backed agent state.",
      authors: ["Prism-Shadow"],
      license: "Apache-2.0",
      keywords: ["internal", "target:x86_64-unknown-linux-musl"],
      integrity: integrityOf(dummyTar),
      channels: [
        {
          kind: "github",
          url: `${RELEASE_ORIGIN}/v0.1.0/agent-state-gix-linux-x64-musl-0.1.0.tgz`,
        },
      ],
    },
    {
      name: "@prismshadow/penguin-plugin-agent-state-gix-darwin-arm64",
      version: "0.1.0",
      description: "Native macOS arm64 binding for git-backed agent state.",
      authors: ["Prism-Shadow"],
      license: "Apache-2.0",
      keywords: ["internal", "target:darwin-arm64"],
      integrity: integrityOf(dummyTar),
      channels: [
        { kind: "github", url: `${RELEASE_ORIGIN}/v0.1.0/agent-state-gix-darwin-arm64-0.1.0.tgz` },
      ],
    },
    {
      name: "@prismshadow/penguin-plugin-telemetry",
      version: "0.1.0",
      description: "Telemetry helper package.",
      authors: ["Prism-Shadow"],
      license: "Apache-2.0",
      keywords: ["internal"],
      integrity: integrityOf(dummyTar),
      channels: [{ kind: "github", url: `${RELEASE_ORIGIN}/v0.1.0/telemetry-0.1.0.tgz` }],
    },
  ];

  const routes = new Map<string, () => Response>([
    [
      `${INDEX_ORIGIN}/assets/@prismshadow/penguin-plugin-agent-state-gix/0.1.0/ifaces.json`,
      () => new Response(facadeIfacesBytes),
    ],
  ]);

  return { entries, routes, facadeIfacesBytes };
}

describe("filterMarketEntries", () => {
  const { entries } = buildFixture();

  it("hides internal entries by default and reveals them with showInternal", () => {
    const visible = filterMarketEntries(entries, {
      hostEnv: { platform: "linux", arch: "x64", libc: "gnu" },
    });
    expect(visible.map((e) => e.name)).toEqual(["@prismshadow/penguin-plugin-agent-state-gix"]);

    const withInternalLinuxGnu = filterMarketEntries(entries, {
      showInternal: true,
      hostEnv: { platform: "linux", arch: "x64", libc: "gnu" },
    });
    expect(withInternalLinuxGnu.map((e) => e.name)).toEqual([
      "@prismshadow/penguin-plugin-agent-state-gix",
      "@prismshadow/penguin-plugin-agent-state-gix-linux-x64-gnu",
      "@prismshadow/penguin-plugin-telemetry",
    ]);
  });

  it("normalizes both standard target triples and VS Code target aliases", () => {
    const mac = filterMarketEntries(entries, {
      showInternal: true,
      hostEnv: { platform: "darwin", arch: "arm64" },
    });
    expect(mac.map((e) => e.name)).toEqual([
      "@prismshadow/penguin-plugin-agent-state-gix",
      "@prismshadow/penguin-plugin-agent-state-gix-darwin-arm64",
      "@prismshadow/penguin-plugin-telemetry",
    ]);

    const allVisible = filterMarketEntries(entries, {
      showInternal: true,
      showAllTargets: true,
      hostEnv: { platform: "win32", arch: "x64" },
    });
    expect(allVisible).toHaveLength(entries.length);
  });
});

describe("resolvePluginInstallPlan", () => {
  it("resolves target-matched native backing package with ZERO tarball downloads", async () => {
    const fixture = buildFixture();
    const fetched: string[] = [];
    const mockFetch = fakeFetch((call) => {
      fetched.push(call.url);
      return fixture.routes.get(call.url)?.() ?? new Response("not found", { status: 404 });
    });

    const linuxPlan = await resolvePluginInstallPlan({
      specifier: "@prismshadow/penguin-plugin-agent-state-gix",
      entries: fixture.entries,
      indexBaseUrls: [`${INDEX_ORIGIN}/index.json`],
      hostEnv: { platform: "linux", arch: "x64", libc: "gnu" },
      fetchImpl: mockFetch.fetch,
    });
    expect(linuxPlan.hostTargetTriple).toBe("x86_64-unknown-linux-gnu");
    expect(linuxPlan.items.map((i) => i.name)).toEqual([
      "@prismshadow/penguin-plugin-agent-state-gix-linux-x64-gnu",
      "@prismshadow/penguin-plugin-agent-state-gix",
    ]);
    expect(fetched.some((u) => u.endsWith(".tgz"))).toBe(false);

    const muslPlan = await resolvePluginInstallPlan({
      specifier: "@prismshadow/penguin-plugin-agent-state-gix",
      requestedFeatures: ["telemetry"],
      entries: fixture.entries,
      indexBaseUrls: [`${INDEX_ORIGIN}/index.json`],
      hostEnv: { platform: "linux", arch: "x64", libc: "musl" },
      fetchImpl: mockFetch.fetch,
    });
    expect(muslPlan.hostTargetTriple).toBe("x86_64-unknown-linux-musl");
    expect(muslPlan.items.map((i) => i.name)).toEqual([
      "@prismshadow/penguin-plugin-agent-state-gix-linux-x64-musl",
      "@prismshadow/penguin-plugin-telemetry",
      "@prismshadow/penguin-plugin-agent-state-gix",
    ]);
  });

  it("refuses tampered ifaces.json, incoherent pins, and unauthorized asset origins", async () => {
    const fixture = buildFixture();
    const tamperedFetch = fakeFetch(() => new Response('{"tampered":true}'));
    await expect(
      resolvePluginInstallPlan({
        specifier: "@prismshadow/penguin-plugin-agent-state-gix",
        entries: fixture.entries,
        indexBaseUrls: [`${INDEX_ORIGIN}/index.json`],
        hostEnv: { platform: "linux", arch: "x64", libc: "gnu" },
        fetchImpl: tamperedFetch.fetch,
      }),
    ).rejects.toThrow(AssetIntegrityError);

    // Incoherent pair: ifaces URL without ifacesIntegrity fails closed before network
    let netCalled = false;
    const noNetFetch = fakeFetch(() => {
      netCalled = true;
      return new Response("unexpected");
    });
    const unpinnedEntries: IndexDocumentEntry[] = [
      { ...fixture.entries[0]!, ifacesIntegrity: undefined },
    ];
    await expect(
      resolvePluginInstallPlan({
        specifier: "@prismshadow/penguin-plugin-agent-state-gix",
        entries: unpinnedEntries,
        indexBaseUrls: [`${INDEX_ORIGIN}/index.json`],
        fetchImpl: noNetFetch.fetch,
      }),
    ).rejects.toThrow(AssetIntegrityError);
    expect(netCalled).toBe(false);

    // Unauthorized external origin in ifaces URL is refused before network
    const ssrfEntries: IndexDocumentEntry[] = [
      { ...fixture.entries[0]!, ifaces: "https://internal.corp/secret/ifaces.json" },
    ];
    await expect(
      resolvePluginInstallPlan({
        specifier: "@prismshadow/penguin-plugin-agent-state-gix",
        entries: ssrfEntries,
        indexBaseUrls: [`${INDEX_ORIGIN}/index.json`],
        fetchImpl: noNetFetch.fetch,
      }),
    ).rejects.toThrow(AssetIntegrityError);
    expect(netCalled).toBe(false);
  });

  it("rejects unknown additive features, negated additive guards, and path-like specifiers", async () => {
    const fixture = buildFixture();
    const mockFetch = fakeFetch(
      (call) => fixture.routes.get(call.url)?.() ?? new Response("not found", { status: 404 }),
    );
    await expect(
      resolvePluginInstallPlan({
        specifier: "../escape",
        entries: fixture.entries,
        fetchImpl: mockFetch.fetch,
      }),
    ).rejects.toThrow(FeatureResolveError);

    await expect(
      resolvePluginInstallPlan({
        specifier: "@prismshadow/penguin-plugin-agent-state-gix",
        requestedFeatures: ["nonexistent"],
        entries: fixture.entries,
        indexBaseUrls: [`${INDEX_ORIGIN}/index.json`],
        hostEnv: { platform: "linux", arch: "x64", libc: "gnu" },
        fetchImpl: mockFetch.fetch,
      }),
    ).rejects.toThrow(/does not declare additive feature 'nonexistent'/);

    const negIfaces = utf8(
      JSON.stringify({
        ifaces: {},
        types: {},
        modules: {},
        plugin: { modules: [], replaces: [] },
        features: { extra: { kind: "additive" } },
        deps: [{ package: "@acme/b", version: "=1.0.0", when: "!extra" }],
      }),
    );
    const dummy = utf8("dummy");
    const negFetch = fakeFetch(() => new Response(negIfaces));
    await expect(
      resolvePluginInstallPlan({
        specifier: "@acme/neg@1.0.0",
        entries: [
          {
            name: "@acme/neg",
            version: "1.0.0",
            description: "Neg",
            authors: ["Acme"],
            license: "MIT",
            ifaces: "neg/ifaces.json",
            ifacesIntegrity: integrityOf(negIfaces),
            integrity: integrityOf(dummy),
            channels: [{ kind: "github", url: `${RELEASE_ORIGIN}/neg.tgz` }],
          },
        ],
        indexBaseUrls: [`${INDEX_ORIGIN}/index.json`],
        fetchImpl: negFetch.fetch,
      }),
    ).rejects.toThrow(/negated additive feature '!extra' is forbidden/);
  });

  it("detects cycles across versioned specifiers, narrows versions order-independently, and preserves exact topo order", async () => {
    const dummy = utf8("dummy-tarball");
    const mkEntry = (
      name: string,
      version: string,
      ifacesBytes?: Uint8Array,
    ): IndexDocumentEntry => ({
      name,
      version,
      description: name,
      authors: ["Acme"],
      license: "MIT",
      ...(ifacesBytes
        ? {
            ifaces: `${name}/${version}/ifaces.json`,
            ifacesIntegrity: integrityOf(ifacesBytes),
          }
        : {}),
      integrity: integrityOf(dummy),
      channels: [{ kind: "github", url: `${RELEASE_ORIGIN}/${name}-${version}.tgz` }],
    });

    // 1. Cycle across versioned specifiers
    const aIfaces = utf8(
      JSON.stringify({
        ifaces: {},
        types: {},
        modules: {},
        plugin: { modules: [], replaces: [] },
        deps: [{ package: "@acme/b", version: "=1.0.0" }],
      }),
    );
    const bCycleIfaces = utf8(
      JSON.stringify({
        ifaces: {},
        types: {},
        modules: {},
        plugin: { modules: [], replaces: [] },
        deps: [{ package: "@acme/a", version: "=1.0.0" }],
      }),
    );
    const cycleRoutes = new Map([
      [`${INDEX_ORIGIN}/@acme/a/1.0.0/ifaces.json`, () => new Response(aIfaces)],
      [`${INDEX_ORIGIN}/@acme/b/1.0.0/ifaces.json`, () => new Response(bCycleIfaces)],
    ]);
    await expect(
      resolvePluginInstallPlan({
        specifier: "@acme/a@1.0.0",
        entries: [mkEntry("@acme/a", "1.0.0", aIfaces), mkEntry("@acme/b", "1.0.0", bCycleIfaces)],
        indexBaseUrls: [`${INDEX_ORIGIN}/index.json`],
        fetchImpl: fakeFetch(
          (call) => cycleRoutes.get(call.url)?.() ?? new Response("not found", { status: 404 }),
        ).fetch,
      }),
    ).rejects.toThrow(/cyclic plugin dependency detected: @acme\/a -> @acme\/b -> @acme\/a/);

    // 2. Order-independent version narrowing + multi-path feature union + exact topo order:
    //    root -> @acme/b (>=1.0.0: picks 2.0.0 first) AND root -> @acme/c -> @acme/b (=1.0.0)[extra]
    //    @acme/b@1.0.0 with `extra` -> @acme/d (=1.0.0)
    const rootIfaces = utf8(
      JSON.stringify({
        ifaces: {},
        types: {},
        modules: {},
        plugin: { modules: [], replaces: [] },
        deps: [
          { package: "@acme/b", version: ">=1.0.0" },
          { package: "@acme/c", version: "=1.0.0" },
        ],
      }),
    );
    const cIfaces = utf8(
      JSON.stringify({
        ifaces: {},
        types: {},
        modules: {},
        plugin: { modules: [], replaces: [] },
        deps: [{ package: "@acme/b", version: "=1.0.0", features: ["extra"] }],
      }),
    );
    const b1Ifaces = utf8(
      JSON.stringify({
        ifaces: {},
        types: {},
        modules: {},
        plugin: { modules: [], replaces: [] },
        features: { extra: { kind: "additive" } },
        deps: [{ package: "@acme/d", version: "=1.0.0", when: "extra" }],
      }),
    );
    const b2Ifaces = utf8(
      JSON.stringify({
        ifaces: {},
        types: {},
        modules: {},
        plugin: { modules: [], replaces: [] },
        features: { extra: { kind: "additive" } },
      }),
    );
    const dagRoutes = new Map([
      [`${INDEX_ORIGIN}/@acme/root/1.0.0/ifaces.json`, () => new Response(rootIfaces)],
      [`${INDEX_ORIGIN}/@acme/b/1.0.0/ifaces.json`, () => new Response(b1Ifaces)],
      [`${INDEX_ORIGIN}/@acme/b/2.0.0/ifaces.json`, () => new Response(b2Ifaces)],
      [`${INDEX_ORIGIN}/@acme/c/1.0.0/ifaces.json`, () => new Response(cIfaces)],
    ]);
    const plan = await resolvePluginInstallPlan({
      specifier: "@acme/root@1.0.0",
      entries: [
        mkEntry("@acme/root", "1.0.0", rootIfaces),
        mkEntry("@acme/b", "1.0.0", b1Ifaces),
        mkEntry("@acme/b", "2.0.0", b2Ifaces),
        mkEntry("@acme/c", "1.0.0", cIfaces),
        mkEntry("@acme/d", "1.0.0"),
      ],
      indexBaseUrls: [`${INDEX_ORIGIN}/index.json`],
      fetchImpl: fakeFetch(
        (call) => dagRoutes.get(call.url)?.() ?? new Response("not found", { status: 404 }),
      ).fetch,
    });
    expect(plan.items.map((i) => `${i.name}@${i.version}`)).toEqual([
      "@acme/d@1.0.0",
      "@acme/b@1.0.0",
      "@acme/c@1.0.0",
      "@acme/root@1.0.0",
    ]);

    // 3. Constraint retraction & deferred missing-feature error on provisional version:
    //    @acme/a@2.0.0 (provisional) pins @acme/b@1.0.0 and lacks `featx`, while @acme/c pins
    //    @acme/a@1.0.0[featx] and @acme/b@2.0.0. Both traversal orders must converge identically.
    const a2Spurious = utf8(
      JSON.stringify({
        ifaces: {},
        types: {},
        modules: {},
        plugin: { modules: [], replaces: [] },
        deps: [{ package: "@acme/b", version: "=1.0.0" }],
      }),
    );
    const a1Valid = utf8(
      JSON.stringify({
        ifaces: {},
        types: {},
        modules: {},
        plugin: { modules: [], replaces: [] },
        features: { featx: { kind: "additive" } },
      }),
    );
    const cRetract = utf8(
      JSON.stringify({
        ifaces: {},
        types: {},
        modules: {},
        plugin: { modules: [], replaces: [] },
        deps: [
          { package: "@acme/a", version: "=1.0.0", features: ["featx"] },
          { package: "@acme/b", version: "=2.0.0" },
        ],
      }),
    );
    for (const order of [
      [
        { package: "@acme/a", version: ">=1.0.0", features: ["featx"] },
        { package: "@acme/c", version: "=1.0.0" },
      ],
      [
        { package: "@acme/c", version: "=1.0.0" },
        { package: "@acme/a", version: ">=1.0.0", features: ["featx"] },
      ],
    ]) {
      const rIfaces = utf8(
        JSON.stringify({
          ifaces: {},
          types: {},
          modules: {},
          plugin: { modules: [], replaces: [] },
          deps: order,
        }),
      );
      const retractRoutes = new Map([
        [`${INDEX_ORIGIN}/@acme/r/1.0.0/ifaces.json`, () => new Response(rIfaces)],
        [`${INDEX_ORIGIN}/@acme/a/1.0.0/ifaces.json`, () => new Response(a1Valid)],
        [`${INDEX_ORIGIN}/@acme/a/2.0.0/ifaces.json`, () => new Response(a2Spurious)],
        [`${INDEX_ORIGIN}/@acme/c/1.0.0/ifaces.json`, () => new Response(cRetract)],
      ]);
      const converged = await resolvePluginInstallPlan({
        specifier: "@acme/r@1.0.0",
        entries: [
          mkEntry("@acme/r", "1.0.0", rIfaces),
          mkEntry("@acme/a", "1.0.0", a1Valid),
          mkEntry("@acme/a", "2.0.0", a2Spurious),
          mkEntry("@acme/b", "1.0.0"),
          mkEntry("@acme/b", "2.0.0"),
          mkEntry("@acme/c", "1.0.0", cRetract),
        ],
        indexBaseUrls: [`${INDEX_ORIGIN}/index.json`],
        fetchImpl: fakeFetch(
          (call) => retractRoutes.get(call.url)?.() ?? new Response("not found", { status: 404 }),
        ).fetch,
      });
      expect(converged.items.map((i) => `${i.name}@${i.version}`)).toEqual([
        "@acme/a@1.0.0",
        "@acme/b@2.0.0",
        "@acme/c@1.0.0",
        "@acme/r@1.0.0",
      ]);
    }

    // 4. Missing indexBaseUrls fails closed even for absolute ifaces URLs, and legacy non-SemVer
    //    or non-canonical sha512 rows do not mask a valid release.
    await expect(
      resolvePluginInstallPlan({
        specifier: "@acme/a@1.0.0",
        entries: [
          {
            ...mkEntry("@acme/a", "1.0.0", a1Valid),
            ifaces: `${INDEX_ORIGIN}/@acme/a/1.0.0/ifaces.json`,
          },
        ],
        fetchImpl: fakeFetch(() => new Response(a1Valid)).fetch,
      }),
    ).rejects.toThrow(AssetIntegrityError);

    const legacyFiltered = await resolvePluginInstallPlan({
      specifier: "@acme/legacy",
      entries: [
        {
          name: "@acme/legacy",
          version: "2026.01.01.1",
          description: "Non-semver legacy",
          authors: ["Acme"],
          license: "MIT",
          integrity: "sha512-abc=",
          channels: [{ kind: "github", url: `${RELEASE_ORIGIN}/legacy-old.tgz` }],
        },
        {
          name: "@acme/legacy",
          version: "9.0.0-01",
          description: "Leading-zero prerelease",
          authors: ["Acme"],
          license: "MIT",
          integrity: integrityOf(dummy),
          channels: [{ kind: "github", url: `${RELEASE_ORIGIN}/legacy-bad-pre.tgz` }],
        },
        {
          name: "@acme/legacy",
          version: "2.0.0",
          description: "Short sha512",
          authors: ["Acme"],
          license: "MIT",
          integrity: "sha512-abc=",
          channels: [{ kind: "github", url: `${RELEASE_ORIGIN}/legacy-2.tgz` }],
        },
        mkEntry("@acme/legacy", "1.5.0"),
      ],
      indexBaseUrls: [`${INDEX_ORIGIN}/index.json`],
      fetchImpl: fakeFetch(() => new Response("unused")).fetch,
    });
    expect(legacyFiltered.items.map((i) => `${i.name}@${i.version}`)).toEqual([
      "@acme/legacy@1.5.0",
    ]);
  });
});

describe("server-side remote asset verification (README & icon)", () => {
  it("verifies remote README and icon against sha512 pins and blocks unauthorized origins and tampering", async () => {
    const readmeBytes = utf8("# Agent State Gix\n\nFast git state.\n");
    const svgBytes = utf8('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"></svg>');
    const indexEntries: IndexDocumentEntry[] = [
      {
        name: "@acme/verified",
        version: "1.0.0",
        description: "Verified plugin",
        authors: ["Acme"],
        license: "MIT",
        readme: "assets/@acme/verified/1.0.0/README.md",
        readmeIntegrity: integrityOf(readmeBytes),
        icon: "assets/@acme/verified/1.0.0/icon.svg",
        iconIntegrity: integrityOf(svgBytes),
      },
      {
        name: "@acme/tampered",
        version: "1.0.0",
        description: "Tampered plugin",
        authors: ["Acme"],
        license: "MIT",
        readme: "assets/@acme/tampered/1.0.0/README.md",
        readmeIntegrity: integrityOf(readmeBytes),
      },
      {
        name: "@acme/ssrf",
        version: "1.0.0",
        description: "Unauthorized origin",
        authors: ["Acme"],
        license: "MIT",
        readme: "https://evil.internal/README.md",
        readmeIntegrity: integrityOf(readmeBytes),
      },
      {
        name: "@acme/unpinned",
        version: "1.0.0",
        description: "Unpinned README",
        authors: ["Acme"],
        license: "MIT",
        readme: "assets/@acme/unpinned/1.0.0/README.md",
      },
    ];

    let forbiddenRequested = false;
    const mockFetch = fakeFetch((call) => {
      if (call.url === `${INDEX_ORIGIN}/index.json`) return jsonResponse(indexEntries);
      if (call.url === `${INDEX_ORIGIN}/assets/@acme/verified/1.0.0/README.md`) {
        return new Response(readmeBytes);
      }
      if (call.url === `${INDEX_ORIGIN}/assets/@acme/verified/1.0.0/icon.svg`) {
        return new Response(svgBytes);
      }
      if (call.url === `${INDEX_ORIGIN}/assets/@acme/tampered/1.0.0/README.md`) {
        return new Response("tampered body");
      }
      forbiddenRequested = true;
      return new Response("should not be requested");
    });

    const registry = httpPluginRegistry(`${INDEX_ORIGIN}/index.json`, {
      fetchImpl: mockFetch.fetch,
    });
    await registry.index();

    expect(await registry.readme("@acme/verified")).toBe("# Agent State Gix\n\nFast git state.\n");
    const icon = await registry.icon?.("@acme/verified");
    expect(icon?.format).toBe("svg");
    expect(await registry.readme("@acme/tampered")).toBeNull();
    expect(await registry.readme("@acme/ssrf")).toBeNull();
    expect(await registry.readme("@acme/unpinned")).toBeNull();
    expect(forbiddenRequested).toBe(false);
  });

  it("verifyAssetIntegrity and fetchVerifiedAsset reject short sha512 pins and cross-origin redirects", async () => {
    expect(() => verifyAssetIntegrity(utf8("hello"), "sha512-short", "test")).toThrow(
      AssetIntegrityError,
    );
    expect(canonicalSha512Digest(`sha512-${"A".repeat(85)}A==`)).not.toBeNull();
    expect(canonicalSha512Digest(`sha512-${"A".repeat(85)}E==`)).toBeNull();
    expect(() =>
      verifyAssetIntegrity(utf8("hello"), `sha512-${"A".repeat(85)}B==`, "test"),
    ).toThrow(AssetIntegrityError);
    let called = false;
    await expect(
      fetchVerifiedAsset(`${INDEX_ORIGIN}/x`, "sha512-short", {
        label: "test",
        fetchImpl: (async () => {
          called = true;
          return new Response("hello");
        }) as unknown as typeof fetch,
      }),
    ).rejects.toThrow(AssetIntegrityError);
    expect(called).toBe(false);

    const bytes = utf8("hello");
    const redirectFetch = fakeFetch(
      () => new Response(null, { status: 302, headers: { location: "https://other.origin/x" } }),
    );
    await expect(
      fetchVerifiedAsset(`${INDEX_ORIGIN}/x`, integrityOf(bytes), {
        label: "test",
        allowedOrigins: allowedOriginsOf([`${INDEX_ORIGIN}/index.json`]),
        fetchImpl: redirectFetch.fetch,
      }),
    ).rejects.toThrow(/unauthorized origin/);
  });
});

describe("vetPluginDirectory", () => {
  it("admits pure native/data packages, refuses explicit unbuilt modules, and rejects missing/directory entries", async () => {
    const nativeDir = await tempDir("penguin-vet-native-");
    await fs.writeFile(
      path.join(nativeDir, "package.json"),
      JSON.stringify({ name: "@acme/native-bin", version: "1.0.0", main: "index.cjs" }),
    );
    await fs.writeFile(path.join(nativeDir, "index.cjs"), "module.exports = { ok: true };\n");
    expect(vetPluginDirectory(nativeDir)).toEqual({ ok: true, library: false, modules: false });

    const unbuiltDir = await tempDir("penguin-vet-unbuilt-");
    await fs.writeFile(
      path.join(unbuiltDir, "package.json"),
      JSON.stringify({
        name: "@acme/unbuilt",
        version: "1.0.0",
        main: "index.js",
        penguin: { modules: ["MyModule"] },
      }),
    );
    expect(vetPluginDirectory(unbuiltDir)).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/without a valid ifaces\.json/),
    });

    const dirEntryDir = await tempDir("penguin-vet-direntry-");
    await fs.writeFile(
      path.join(dirEntryDir, "package.json"),
      JSON.stringify({ name: "@acme/direntry", version: "1.0.0", main: "dist" }),
    );
    await fs.mkdir(path.join(dirEntryDir, "dist"));
    await fs.writeFile(
      path.join(dirEntryDir, "ifaces.json"),
      JSON.stringify({
        ifaces: {},
        types: {},
        modules: { M: { name: "M", requires: {}, provides: {}, contributes: {}, children: [] } },
        plugin: { modules: ["M"], replaces: [] },
      }),
    );
    expect(vetPluginDirectory(dirEntryDir)).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/not a regular file/),
    });

    const corruptIfacesDir = await tempDir("penguin-vet-corrupt-");
    await fs.writeFile(
      path.join(corruptIfacesDir, "package.json"),
      JSON.stringify({ name: "@acme/corrupt", version: "1.0.0" }),
    );
    await fs.writeFile(path.join(corruptIfacesDir, "ifaces.json"), "{not-json");
    expect(vetPluginDirectory(corruptIfacesDir)).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/invalid ifaces\.json/),
    });

    // ZIP archive rejects path collisions (leaf AND folded parent directories) and dropped ifaces.json
    const collidingZip = zipSync({
      "package.json": strToU8(JSON.stringify({ name: "@acme/collide", version: "1.0.0" })),
      "Package.json": strToU8(JSON.stringify({ name: "@acme/other", version: "1.0.0" })),
    });
    await expect(parsePluginArchive(collidingZip)).rejects.toThrow(/colliding entry paths/);

    const collidingParentZip = zipSync({
      "package.json": strToU8(JSON.stringify({ name: "@acme/dircollide", version: "1.0.0" })),
      "Sub/a.txt": strToU8("a"),
      "sub/b.txt": strToU8("b"),
    });
    await expect(parsePluginArchive(collidingParentZip)).rejects.toThrow(
      /colliding directory spellings/,
    );

    const droppedIfacesZip = zipSync({
      "package.json": strToU8(
        JSON.stringify({ name: "@acme/dropped", version: "1.0.0", files: ["dist"] }),
      ),
      "dist/index.js": strToU8("export default {};\n"),
      "ifaces.json": strToU8(
        JSON.stringify({
          ifaces: {},
          types: {},
          modules: { M: { name: "M", requires: {}, provides: {}, contributes: {}, children: [] } },
          plugin: { modules: ["M"], replaces: [] },
        }),
      ),
    });
    await expect(parsePluginArchive(droppedIfacesZip)).rejects.toThrow(
      /excluded by package\.json "files"/,
    );

    // Nested package.json between code entry and package root is refused by vetPluginDirectory
    const nestedPkgDir = await tempDir("penguin-vet-nested-");
    await fs.writeFile(
      path.join(nestedPkgDir, "package.json"),
      JSON.stringify({ name: "@acme/nested", version: "1.0.0", main: "sub/index.js" }),
    );
    await fs.writeFile(
      path.join(nestedPkgDir, "ifaces.json"),
      JSON.stringify({
        ifaces: {},
        types: {},
        modules: { M: { name: "M", requires: {}, provides: {}, contributes: {}, children: [] } },
        plugin: { modules: ["M"], replaces: [] },
      }),
    );
    await fs.mkdir(path.join(nestedPkgDir, "sub"));
    await fs.writeFile(
      path.join(nestedPkgDir, "sub", "package.json"),
      JSON.stringify({ name: "@acme/sub", version: "1.0.0" }),
    );
    await fs.writeFile(path.join(nestedPkgDir, "sub", "index.js"), "export default {};\n");
    expect(vetPluginDirectory(nestedPkgDir)).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/nested package\.json/),
    });

    // Missing module manifest in ifaces.json is refused by vetPluginDirectory
    const missingManifestDir = await tempDir("penguin-vet-missing-manifest-");
    await fs.writeFile(
      path.join(missingManifestDir, "package.json"),
      JSON.stringify({ name: "@acme/nomod", version: "1.0.0", main: "index.js" }),
    );
    await fs.writeFile(path.join(missingManifestDir, "index.js"), "export default {};\n");
    await fs.writeFile(
      path.join(missingManifestDir, "ifaces.json"),
      JSON.stringify({
        ifaces: {},
        types: {},
        modules: {},
        plugin: { modules: ["MissingMod"], replaces: [] },
      }),
    );
    expect(vetPluginDirectory(missingManifestDir)).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/missing from ifaces\.json manifests/),
    });
  });

  it("retains contested pins across unrelated restarts and honors default-enabled config guards", async () => {
    const assets = new Map<string, Uint8Array>();
    const add = (
      name: string,
      version: string,
      doc: {
        features?: Record<string, { kind: "additive" | "config"; default?: boolean }>;
        deps?: Array<{ package: string; version: string; when?: string; features?: string[] }>;
      },
    ): IndexDocumentEntry => {
      const bytes = utf8(
        JSON.stringify({
          ifaces: {},
          types: {},
          modules: {},
          plugin: { modules: [], replaces: [] },
          ...doc,
        }),
      );
      const url = `${INDEX_ORIGIN}/ifaces/${name.replace("/", "_")}-${version}.json`;
      assets.set(url, bytes);
      return {
        name,
        version,
        description: `${name}@${version}`,
        authors: [],
        license: "MIT",
        ifaces: url,
        ifacesIntegrity: integrityOf(bytes),
        integrity: integrityOf(utf8(`tarball-${name}-${version}`)),
        channels: [
          {
            kind: "github",
            url: `${RELEASE_ORIGIN}/v${version}/${name.replace("/", "_")}-${version}.tgz`,
          },
        ],
      };
    };

    // Root -> C (>=1.0.0, tries C@2 which requests B=2.0.0) AND Root -> B=1.0.0 (which pins C=1.0.0)
    // Restarting to narrow C to 1.0.0 must retain B@1.0.0 and converge cleanly to B@1 + C@1.
    // Root also has config feature `cpu` (default: true) guarding `@acme/cpu-rt`.
    const entries: IndexDocumentEntry[] = [
      add("@acme/root", "1.0.0", {
        features: { cpu: { kind: "config", default: true }, gpu: { kind: "config" } },
        deps: [
          { package: "@acme/c", version: ">=1.0.0" },
          { package: "@acme/b", version: "=1.0.0" },
          { package: "@acme/cpu-rt", version: ">=1.0.0", when: "cpu && !gpu" },
        ],
      }),
      add("@acme/b", "1.0.0", { deps: [{ package: "@acme/c", version: "=1.0.0" }] }),
      add("@acme/b", "2.0.0", {}),
      add("@acme/c", "1.0.0", {}),
      add("@acme/c", "2.0.0", { deps: [{ package: "@acme/b", version: "=2.0.0" }] }),
      add("@acme/cpu-rt", "1.0.0", {}),
    ];

    const plan = await resolvePluginInstallPlan({
      specifier: "@acme/root@1.0.0",
      entries,
      indexBaseUrls: [`${INDEX_ORIGIN}/index.json`],
      hostEnv: { platform: "linux", arch: "x64", libc: "gnu" },
      fetchImpl: fakeFetch((call) => {
        const body = assets.get(call.url);
        return body === undefined ? new Response("not found", { status: 404 }) : new Response(body);
      }).fetch,
    });

    expect(plan.items.map((n) => `${n.name}@${n.version}`).sort()).toEqual([
      "@acme/b@1.0.0",
      "@acme/c@1.0.0",
      "@acme/cpu-rt@1.0.0",
      "@acme/root@1.0.0",
    ]);

    // Provisional cycle (a@2 -> b@2 -> a@2, a@2 -> c) rescued by non-cycle pin (c -> a@1 -> b@1)
    // must converge identically in EVERY sibling permutation.
    for (const order of [
      [
        { package: "@acme/pa", version: ">=1.0.0" },
        { package: "@acme/pb", version: ">=1.0.0" },
        { package: "@acme/pc", version: ">=1.0.0" },
      ],
      [
        { package: "@acme/pb", version: ">=1.0.0" },
        { package: "@acme/pa", version: ">=1.0.0" },
        { package: "@acme/pc", version: ">=1.0.0" },
      ],
      [
        { package: "@acme/pc", version: ">=1.0.0" },
        { package: "@acme/pb", version: ">=1.0.0" },
        { package: "@acme/pa", version: ">=1.0.0" },
      ],
    ]) {
      const cycleEntries: IndexDocumentEntry[] = [
        add("@acme/proot", "1.0.0", { deps: order }),
        add("@acme/pa", "2.0.0", {
          deps: [
            { package: "@acme/pb", version: ">=1.0.0" },
            { package: "@acme/pc", version: ">=1.0.0" },
          ],
        }),
        add("@acme/pb", "2.0.0", { deps: [{ package: "@acme/pa", version: "=2.0.0" }] }),
        add("@acme/pc", "1.0.0", { deps: [{ package: "@acme/pa", version: "=1.0.0" }] }),
        add("@acme/pa", "1.0.0", { deps: [{ package: "@acme/pb", version: "=1.0.0" }] }),
        add("@acme/pb", "1.0.0", {}),
      ];
      const rescued = await resolvePluginInstallPlan({
        specifier: "@acme/proot@1.0.0",
        entries: cycleEntries,
        indexBaseUrls: [`${INDEX_ORIGIN}/index.json`],
        hostEnv: { platform: "linux", arch: "x64", libc: "gnu" },
        fetchImpl: fakeFetch((call) => {
          const body = assets.get(call.url);
          return body === undefined
            ? new Response("not found", { status: 404 })
            : new Response(body);
        }).fetch,
      });
      expect(rescued.items.map((n) => `${n.name}@${n.version}`).sort()).toEqual([
        "@acme/pa@1.0.0",
        "@acme/pb@1.0.0",
        "@acme/pc@1.0.0",
        "@acme/proot@1.0.0",
      ]);
    }

    // Additive feature request arriving through a provisional cycle (`A -> B@2 -> C -> A[fast]`
    // where `fast` pins `B@1`) merges features and resolves identically in both `[A, C]` and `[C, A]`.
    for (const order of [
      [
        { package: "@acme/fa", version: ">=1.0.0" },
        { package: "@acme/fc", version: ">=1.0.0" },
      ],
      [
        { package: "@acme/fc", version: ">=1.0.0" },
        { package: "@acme/fa", version: ">=1.0.0" },
      ],
    ]) {
      const featCycleEntries: IndexDocumentEntry[] = [
        add("@acme/froot", "1.0.0", { deps: order }),
        add("@acme/fa", "1.0.0", {
          features: { fast: { kind: "additive" } },
          deps: [
            { package: "@acme/fb", version: ">=1.0.0" },
            { package: "@acme/fb", version: "=1.0.0", when: "fast" },
          ],
        }),
        add("@acme/fb", "2.0.0", { deps: [{ package: "@acme/fc", version: ">=1.0.0" }] }),
        add("@acme/fb", "1.0.0", {}),
        add("@acme/fc", "1.0.0", {
          deps: [{ package: "@acme/fa", version: ">=1.0.0", features: ["fast"] }],
        }),
      ];
      const resolved = await resolvePluginInstallPlan({
        specifier: "@acme/froot@1.0.0",
        entries: featCycleEntries,
        indexBaseUrls: [`${INDEX_ORIGIN}/index.json`],
        hostEnv: { platform: "linux", arch: "x64", libc: "gnu" },
        fetchImpl: fakeFetch((call) => {
          const body = assets.get(call.url);
          return body === undefined
            ? new Response("not found", { status: 404 })
            : new Response(body);
        }).fetch,
      });
      expect(resolved.items.map((n) => `${n.name}@${n.version}`).sort()).toEqual([
        "@acme/fa@1.0.0",
        "@acme/fb@1.0.0",
        "@acme/fc@1.0.0",
        "@acme/froot@1.0.0",
      ]);
    }

    // Subpath-only `exports` (e.g. `{ "./driver": "./dist/driver.js" }`) on a library-only Skills
    // package does not count as a missing root runtime entry.
    const subpathLibDir = await tempDir("penguin-vet-subpath-");
    await fs.writeFile(
      path.join(subpathLibDir, "package.json"),
      JSON.stringify({
        name: "@acme/subpath-skills",
        version: "1.0.0",
        exports: { "./driver": "./dist/driver.js" },
      }),
    );
    await fs.writeFile(
      path.join(subpathLibDir, "ifaces.json"),
      JSON.stringify({
        ifaces: {},
        types: {},
        modules: {
          SkillsMod: {
            name: "SkillsMod",
            requires: {},
            provides: {},
            contributes: {
              "PluginLibraryModule.skills": [
                { id: "subpath.demo", name: "demo", path: "skills/demo" },
              ],
            },
            children: [],
          },
        },
        plugin: { modules: ["SkillsMod"], replaces: [] },
      }),
    );
    expect(vetPluginDirectory(subpathLibDir)).toEqual({
      ok: true,
      library: true,
      modules: false,
    });

    // Provisional `a@3` whose transitive dep requests `a=2.0.0` must not block narrowing to `a=1.0.0`
    // requested independently by `root -> facade -> a=1.0.0`.
    const indepEntries: IndexDocumentEntry[] = [
      add("@acme/iroot", "1.0.0", { deps: [{ package: "@acme/ifacade", version: ">=1.0.0" }] }),
      add("@acme/ifacade", "1.0.0", { deps: [{ package: "@acme/ia", version: "=1.0.0" }] }),
      add("@acme/ia", "3.0.0", { deps: [{ package: "@acme/id", version: ">=1.0.0" }] }),
      add("@acme/id", "1.0.0", { deps: [{ package: "@acme/ia", version: "=2.0.0" }] }),
      add("@acme/ia", "2.0.0", {}),
      add("@acme/ia", "1.0.0", {}),
    ];
    const indepPlan = await resolvePluginInstallPlan({
      specifier: "@acme/iroot@1.0.0",
      entries: indepEntries,
      indexBaseUrls: [`${INDEX_ORIGIN}/index.json`],
      hostEnv: { platform: "linux", arch: "x64", libc: "gnu" },
      fetchImpl: fakeFetch((call) => {
        const body = assets.get(call.url);
        return body === undefined ? new Response("not found", { status: 404 }) : new Response(body);
      }).fetch,
    });
    expect(indepPlan.items.map((n) => `${n.name}@${n.version}`).sort()).toEqual([
      "@acme/ia@1.0.0",
      "@acme/ifacade@1.0.0",
      "@acme/iroot@1.0.0",
    ]);

    // Strict version constraint operators (=v, >=v, >v): compatible combinations narrow cleanly
    // while incompatible combinations (=1.0.0 vs >1.0.0, =1.0.0 vs >=2.0.0) fail with conflicts.
    const opEntries: IndexDocumentEntry[] = [
      add("@acme/op-ok", "1.0.0", {
        deps: [
          { package: "@acme/shared", version: ">1.0.0" },
          { package: "@acme/helper", version: ">=1.0.0" },
        ],
      }),
      add("@acme/helper", "1.0.0", { deps: [{ package: "@acme/shared", version: "=1.5.0" }] }),
      add("@acme/op-bad-gt", "1.0.0", {
        deps: [
          { package: "@acme/shared", version: ">1.0.0" },
          { package: "@acme/pin1", version: "=1.0.0" },
        ],
      }),
      add("@acme/op-bad-gte", "1.0.0", {
        deps: [
          { package: "@acme/shared", version: ">=2.0.0" },
          { package: "@acme/pin1", version: "=1.0.0" },
        ],
      }),
      add("@acme/pin1", "1.0.0", { deps: [{ package: "@acme/shared", version: "=1.0.0" }] }),
      add("@acme/op-unsat", "1.0.0", {
        deps: [{ package: "@acme/shared", version: ">2.0.0" }],
      }),
      add("@acme/shared", "1.0.0", {}),
      add("@acme/shared", "1.5.0", {}),
      add("@acme/shared", "2.0.0", {}),
    ];
    const opFetch = fakeFetch((call) => {
      const body = assets.get(call.url);
      return body === undefined ? new Response("not found", { status: 404 }) : new Response(body);
    }).fetch;

    const okOpPlan = await resolvePluginInstallPlan({
      specifier: "@acme/op-ok@1.0.0",
      entries: opEntries,
      indexBaseUrls: [`${INDEX_ORIGIN}/index.json`],
      hostEnv: { platform: "linux", arch: "x64", libc: "gnu" },
      fetchImpl: opFetch,
    });
    expect(okOpPlan.items.map((n) => `${n.name}@${n.version}`).sort()).toEqual([
      "@acme/helper@1.0.0",
      "@acme/op-ok@1.0.0",
      "@acme/shared@1.5.0",
    ]);

    await expect(
      resolvePluginInstallPlan({
        specifier: "@acme/op-bad-gt@1.0.0",
        entries: opEntries,
        indexBaseUrls: [`${INDEX_ORIGIN}/index.json`],
        hostEnv: { platform: "linux", arch: "x64", libc: "gnu" },
        fetchImpl: opFetch,
      }),
    ).rejects.toThrow(/conflicting versions for @acme\/shared/);

    await expect(
      resolvePluginInstallPlan({
        specifier: "@acme/op-bad-gte@1.0.0",
        entries: opEntries,
        indexBaseUrls: [`${INDEX_ORIGIN}/index.json`],
        hostEnv: { platform: "linux", arch: "x64", libc: "gnu" },
        fetchImpl: opFetch,
      }),
    ).rejects.toThrow(/conflicting versions for @acme\/shared/);

    await expect(
      resolvePluginInstallPlan({
        specifier: "@acme/op-unsat@1.0.0",
        entries: opEntries,
        indexBaseUrls: [`${INDEX_ORIGIN}/index.json`],
        hostEnv: { platform: "linux", arch: "x64", libc: "gnu" },
        fetchImpl: opFetch,
      }),
    ).rejects.toThrow(/was not found in the plugin index/);

    // Provisional `a@2.0.0` emitting an unsatisfiable `b>2.0.0` while `b@2.0.0` pins `a=1.0.0`
    // must converge cleanly to `a@1.0.0 + b@2.0.0` without oscillating.
    const noOscEntries: IndexDocumentEntry[] = [
      add("@acme/osc-root", "1.0.0", {
        deps: [
          { package: "@acme/osc-a", version: ">=1.0.0" },
          { package: "@acme/osc-b", version: ">=1.0.0" },
        ],
      }),
      add("@acme/osc-a", "2.0.0", { deps: [{ package: "@acme/osc-b", version: ">2.0.0" }] }),
      add("@acme/osc-a", "1.0.0", {}),
      add("@acme/osc-b", "2.0.0", { deps: [{ package: "@acme/osc-a", version: "=1.0.0" }] }),
    ];
    const noOscPlan = await resolvePluginInstallPlan({
      specifier: "@acme/osc-root@1.0.0",
      entries: noOscEntries,
      indexBaseUrls: [`${INDEX_ORIGIN}/index.json`],
      hostEnv: { platform: "linux", arch: "x64", libc: "gnu" },
      fetchImpl: opFetch,
    });
    expect(noOscPlan.items.map((n) => `${n.name}@${n.version}`).sort()).toEqual([
      "@acme/osc-a@1.0.0",
      "@acme/osc-b@2.0.0",
      "@acme/osc-root@1.0.0",
    ]);

    // Symmetric mutual downgrade (a@2 -> b=1, b@2 -> a=1, a@1 -> {}, b@1 -> {}) must converge
    // deterministically to a valid acyclic plan regardless of sibling order.
    for (const order of [
      [
        { package: "@acme/sym-a", version: ">=1.0.0" },
        { package: "@acme/sym-b", version: ">=1.0.0" },
      ],
      [
        { package: "@acme/sym-b", version: ">=1.0.0" },
        { package: "@acme/sym-a", version: ">=1.0.0" },
      ],
    ]) {
      const symEntries: IndexDocumentEntry[] = [
        add("@acme/sym-root", "1.0.0", { deps: order }),
        add("@acme/sym-a", "2.0.0", { deps: [{ package: "@acme/sym-b", version: "=1.0.0" }] }),
        add("@acme/sym-a", "1.0.0", {}),
        add("@acme/sym-b", "2.0.0", { deps: [{ package: "@acme/sym-a", version: "=1.0.0" }] }),
        add("@acme/sym-b", "1.0.0", {}),
      ];
      const symPlan = await resolvePluginInstallPlan({
        specifier: "@acme/sym-root@1.0.0",
        entries: symEntries,
        indexBaseUrls: [`${INDEX_ORIGIN}/index.json`],
        hostEnv: { platform: "linux", arch: "x64", libc: "gnu" },
        fetchImpl: opFetch,
      });
      expect(symPlan.items.map((n) => `${n.name}@${n.version}`).sort()).toEqual([
        "@acme/sym-a@2.0.0",
        "@acme/sym-b@1.0.0",
        "@acme/sym-root@1.0.0",
      ]);
    }

    // Stable sibling pins A=1 while doomed provisional A@2 pins B=1 (where B@1 <-> C@1 is cyclic):
    // A's provisional pin on B must be dropped so the plan converges cleanly to A@1 + B@2.
    const doomedCycleEntries: IndexDocumentEntry[] = [
      add("@acme/dc-root", "1.0.0", {
        deps: [
          { package: "@acme/dc-a", version: ">=1.0.0" },
          { package: "@acme/dc-b", version: ">=1.0.0" },
          { package: "@acme/dc-s", version: "=1.0.0" },
        ],
      }),
      add("@acme/dc-s", "1.0.0", { deps: [{ package: "@acme/dc-a", version: "=1.0.0" }] }),
      add("@acme/dc-a", "2.0.0", { deps: [{ package: "@acme/dc-b", version: "=1.0.0" }] }),
      add("@acme/dc-a", "1.0.0", {}),
      add("@acme/dc-b", "2.0.0", {}),
      add("@acme/dc-b", "1.0.0", { deps: [{ package: "@acme/dc-c", version: "=1.0.0" }] }),
      add("@acme/dc-c", "1.0.0", { deps: [{ package: "@acme/dc-b", version: "=1.0.0" }] }),
    ];
    const doomedCyclePlan = await resolvePluginInstallPlan({
      specifier: "@acme/dc-root@1.0.0",
      entries: doomedCycleEntries,
      indexBaseUrls: [`${INDEX_ORIGIN}/index.json`],
      hostEnv: { platform: "linux", arch: "x64", libc: "gnu" },
      fetchImpl: opFetch,
    });
    expect(doomedCyclePlan.items.map((n) => `${n.name}@${n.version}`).sort()).toEqual([
      "@acme/dc-a@1.0.0",
      "@acme/dc-b@2.0.0",
      "@acme/dc-root@1.0.0",
      "@acme/dc-s@1.0.0",
    ]);

    // Diamond backtracking with doomed provisional A@2 -> B=1, S -> A=1, A@1 -> C=1, B@2 -> C=2,
    // C@1 -> B=1 (both with single-version S and multi-version S, across sibling orders) must
    // converge to A@1 + B@1 + C@1 + S without getting stranded on a false C conflict.
    for (const order of [
      [
        { package: "@acme/db-a", version: ">=1.0.0" },
        { package: "@acme/db-b", version: ">=1.0.0" },
        { package: "@acme/db-s", version: ">=1.0.0" },
      ],
      [
        { package: "@acme/db-b", version: ">=1.0.0" },
        { package: "@acme/db-s", version: ">=1.0.0" },
        { package: "@acme/db-a", version: ">=1.0.0" },
      ],
    ]) {
      const diamondEntries: IndexDocumentEntry[] = [
        add("@acme/db-root", "1.0.0", { deps: order }),
        add("@acme/db-s", "2.0.0", { deps: [{ package: "@acme/db-a", version: "=1.0.0" }] }),
        add("@acme/db-s", "1.0.0", { deps: [{ package: "@acme/db-a", version: "=1.0.0" }] }),
        add("@acme/db-a", "2.0.0", { deps: [{ package: "@acme/db-b", version: "=1.0.0" }] }),
        add("@acme/db-a", "1.0.0", { deps: [{ package: "@acme/db-c", version: "=1.0.0" }] }),
        add("@acme/db-b", "2.0.0", { deps: [{ package: "@acme/db-c", version: "=2.0.0" }] }),
        add("@acme/db-b", "1.0.0", {}),
        add("@acme/db-c", "2.0.0", {}),
        add("@acme/db-c", "1.0.0", { deps: [{ package: "@acme/db-b", version: "=1.0.0" }] }),
      ];
      const diamondPlan = await resolvePluginInstallPlan({
        specifier: "@acme/db-root@1.0.0",
        entries: diamondEntries,
        indexBaseUrls: [`${INDEX_ORIGIN}/index.json`],
        hostEnv: { platform: "linux", arch: "x64", libc: "gnu" },
        fetchImpl: opFetch,
      });
      expect(diamondPlan.items.map((n) => `${n.name}@${n.version}`).sort()).toEqual([
        "@acme/db-a@1.0.0",
        "@acme/db-b@1.0.0",
        "@acme/db-c@1.0.0",
        "@acme/db-root@1.0.0",
        "@acme/db-s@2.0.0",
      ]);
    }

    // Conflict-directed backjumping skips unrelated multi-version siblings instead of hitting
    // exponential chronological backtracking when an independent branch has an unsatisfiable conflict.
    const cbjDeps: Array<{ package: string; version: string }> = [];
    const cbjEntries: IndexDocumentEntry[] = [];
    for (let i = 0; i < 14; i++) {
      const pkg = `@acme/cbj-a${String(i).padStart(2, "0")}`;
      cbjDeps.push({ package: pkg, version: ">=1.0.0" });
      cbjEntries.push(add(pkg, "2.0.0", {}), add(pkg, "1.0.0", {}));
    }
    cbjDeps.push({ package: "@acme/cbj-z", version: ">=1.0.0" });
    cbjEntries.push(
      add("@acme/cbj-root", "1.0.0", { deps: cbjDeps }),
      add("@acme/cbj-z", "2.0.0", {
        deps: [
          { package: "@acme/cbj-leaf", version: "=1.0.0" },
          { package: "@acme/cbj-leaf", version: "=2.0.0" },
        ],
      }),
      add("@acme/cbj-z", "1.0.0", {
        deps: [
          { package: "@acme/cbj-leaf", version: "=1.0.0" },
          { package: "@acme/cbj-leaf", version: "=2.0.0" },
        ],
      }),
      add("@acme/cbj-leaf", "1.0.0", {}),
      add("@acme/cbj-leaf", "2.0.0", {}),
    );
    await expect(
      resolvePluginInstallPlan({
        specifier: "@acme/cbj-root@1.0.0",
        entries: cbjEntries,
        indexBaseUrls: [`${INDEX_ORIGIN}/index.json`],
        hostEnv: { platform: "linux", arch: "x64", libc: "gnu" },
        fetchImpl: opFetch,
      }),
    ).rejects.toThrow(/conflicting versions for @acme\/cbj-leaf/);

    // A real package literally named `root` must not collide with the caller requester sentinel
    // when backtracking across candidate versions.
    const literalRootEntries: IndexDocumentEntry[] = [
      add("@acme/uses-root", "1.0.0", { deps: [{ package: "root", version: ">=1.0.0" }] }),
      add("root", "2.0.0", { deps: [{ package: "@acme/does-not-exist", version: "=1.0.0" }] }),
      add("root", "1.0.0", {}),
    ];
    const literalRootPlan = await resolvePluginInstallPlan({
      specifier: "@acme/uses-root@1.0.0",
      entries: literalRootEntries,
      indexBaseUrls: [`${INDEX_ORIGIN}/index.json`],
      hostEnv: { platform: "linux", arch: "x64", libc: "gnu" },
      fetchImpl: opFetch,
    });
    expect(literalRootPlan.items.map((n) => `${n.name}@${n.version}`).sort()).toEqual([
      "@acme/uses-root@1.0.0",
      "root@1.0.0",
    ]);

    // ZIP with `.npmignore` re-including a default-ignored `*.orig` file must pass without
    // double-packing rejection.
    const npmignoreZip = zipSync({
      "package.json": strToU8(JSON.stringify({ name: "@acme/orig-ok", version: "1.0.0" })),
      ".npmignore": strToU8("!template.orig\n"),
      "template.orig": strToU8("keep me\n"),
    });
    const parsedOrig = await parsePluginArchive(npmignoreZip);
    expect(parsedOrig.name).toBe("@acme/orig-ok");
    expect(parsedOrig.files.has("template.orig")).toBe(true);
  });
});
