/**
 * The RFC index's reading of the documents under `rfcs/` and the labeled GitHub PR status records.
 *
 * - A document under `rfcs/` has landed: it links its in-site page, carrying the raw document the
 *   page renders. Its header carries no pull-request bullets.
 * - A PR record carried by an open, draft, or closed RFC PR links to that PR and carries no
 *   in-site page.
 * - An open RFC PR carrying a revision of a landed document is recorded as the entry's open
 *   edition and open revision.
 * - An RFC page's header is computed: its current version from `## Changes`, its related PRs from
 *   the records that edit it or carry its `PRFC-NNNN` label, and its update date from the last
 *   of those opened or merged.
 * - Build-time PR status refresh caches results for 24 hours and reads a merged PR's documents once.
 */
import { describe, expect, it, vi } from "vitest";
import {
  compareSemver,
  loadConfig,
  MAX_AGE_MS,
  refreshRfcPrStatusCache,
  rfcDocVersion as extractRfcVersion,
  rfcLabelsFor,
  rfcNumbersInPaths,
} from "artspec";
import {
  buildRfcIndex,
  buildRfcSearchRecords,
  buildRfcTree,
  collapsibleRfcTreeKeys,
  compareRfcVersionTuple,
  countRfcTreeDescendantEntries,
  findRfcSearchMatchRanges,
  findUncategorizedRfcs,
  isMajorRfcVersion,
  isValidRfcSemver,
  readRfcTreeCollapsed,
  relatedRfcPrs,
  RFC_TREE_COLLAPSED_STORAGE_KEY,
  rfcBodyMarkdown,
  rfcDocVersion,
  rfcEntries,
  rfcEntryMeta,
  rfcEntryOf,
  rfcEntryShortTitle,
  rfcEntryTitle,
  rfcPagerFor,
  rfcTree,
  searchRfcRecords,
  shortRfcNumber,
  shortRfcTitle,
  writeRfcTreeCollapsed,
} from "../src/lib/rfcs";
import type { RfcPrRecord, RfcTreeNode } from "../src/lib/rfcs";
import { rfcIndexMarkdown } from "../src/pages/rfcs";

const OPEN_REVISION_PR = "https://github.com/Prism-Shadow/penguin-harness/pull/1560";

const landedEn = [
  "# PRFC-0001 Module",
  "",
  "[中文版](PRFC-0001-module.zh.md)",
  "",
  "- Feature Name: `module`",
  "- Start Date: 2026-09-02",
  "",
  "## Motivation",
  "",
  "One module system for the harness.",
  "",
  "## Changes",
  "",
  "### v1.1.0",
  "",
  "- Updated: a revision.",
  "",
  "### v1.0.0",
  "",
  "- Added: migrated into the main repository.",
].join("\n");

const landedZh = [
  "# PRFC-0001 模块",
  "",
  "[English](PRFC-0001-module.md)",
  "",
  "- Feature Name: `module`",
  "",
  "## 动机",
].join("\n");

const nativeLanded = [
  "# PRFC-0021 Distro Channels",
  "",
  "- Feature Name: `distro-channels`",
  "- Start Date: 2026-10-23",
  "",
  "## Summary",
].join("\n");

const landedPlugin = landedEn
  .replace("PRFC-0001 Module", "PRFC-0003 Plugin")
  .replace("PRFC-0001-module.zh.md", "PRFC-0003-plugin.zh.md");

function record(over: Partial<RfcPrRecord> & Pick<RfcPrRecord, "number">): RfcPrRecord {
  return {
    title: `PR #${over.number}`,
    url: `https://github.com/Prism-Shadow/penguin-harness/pull/${over.number}`,
    status: "merged",
    baseRefName: "main",
    headRefOid: `sha-${over.number}`,
    rfcs: [],
    ...over,
  };
}

describe("buildRfcIndex", () => {
  it("classifies a document under rfcs/ as merged and links into the in-site page", () => {
    const entry = buildRfcIndex({ "PRFC-0001-module.md": landedEn })[0]!;
    expect(entry.status).toBe("merged");
    expect(entry.title).toBe("PRFC-0001 Module");
    expect(entry.number).toBe("PRFC-0001");
    expect(entry.en?.href).toBe("/rfcs/PRFC-0001-module");
    expect(entry.en?.file).toBe("PRFC-0001-module.md");
    expect(entry.en?.raw).toContain("# PRFC-0001 Module");
    expect(entry.zh).toBeUndefined();
  });

  it("reads the Chinese document too, and a document with no marker at all is merged", () => {
    const index = buildRfcIndex({
      "PRFC-0001-module.zh.md": landedZh,
      "PRFC-0021-distros.md": nativeLanded,
    });
    expect(index.map((entry) => entry.number)).toEqual(["PRFC-0001", "PRFC-0021"]);
    expect(index[0]!.status).toBe("merged");
    expect(index[0]!.titleZh).toBe("PRFC-0001 模块");
    expect(index[0]!.zh?.href).toBe("/rfcs/PRFC-0001-module.zh");
    expect(index[1]!.status).toBe("merged");
  });

  it("an open RFC PR editing a landed document is its open revision; a closed draft links nowhere", () => {
    const entry = buildRfcIndex({ "PRFC-0003-plugin.md": landedPlugin }, [
      record({
        number: 1560,
        status: "open",
        rfcs: [{ id: "PRFC-0003-plugin", number: "PRFC-0003", title: "PRFC-0003 Plugin" }],
      }),
    ])[0]!;
    expect(entry.status).toBe("merged");
    expect(entry.openRevision?.href).toBe(OPEN_REVISION_PR);

    const closedDraft = buildRfcIndex({}, [
      record({
        number: 12,
        status: "closed",
        rfcs: [
          {
            id: "PRFC-0005-plugin-versioning",
            number: "PRFC-0005",
            title: "PRFC-0005 Plugin Versioning",
          },
        ],
      }),
    ]);
    expect(closedDraft).toEqual([]);
  });

  it("merges request-for-comments GitHub PR records and ignores non-main base branches", () => {
    const index = buildRfcIndex({ "PRFC-0001-module.md": landedEn }, [
      {
        number: 1229,
        title: "docs(rfcs): draft RFC PRFC-0004 - plugin scope",
        url: "https://github.com/Prism-Shadow/penguin-harness/pull/1229",
        status: "open",
        baseRefName: "main",
        headRefOid: "abc",
        rfcs: [
          {
            id: "PRFC-0004-plugin-scope",
            number: "PRFC-0004",
            title: "PRFC-0004 Plugin Scope",
            titleZh: "PRFC-0004 插件的作用域",
          },
        ],
      },
      {
        number: 1559,
        title: "docs: define module, pass, and plugin semantics",
        url: "https://github.com/Prism-Shadow/penguin-harness/pull/1559",
        status: "merged",
        baseRefName: "feat/compile-module-pass",
        headRefOid: "def",
        rfcs: [
          {
            id: "PRFC-0025-module-pass",
            number: "PRFC-0025",
            title: "PRFC-0025 Module Pass: immutable operators before boot",
          },
        ],
      },
      {
        number: 1560,
        title: "feat: add module passes",
        url: "https://github.com/Prism-Shadow/penguin-harness/pull/1560",
        status: "draft",
        baseRefName: "main",
        headRefOid: "ghi",
        rfcs: [
          {
            id: "PRFC-0025-module-pass",
            number: "PRFC-0025",
            title: "PRFC-0025 Module Pass: immutable operators before boot",
          },
        ],
      },
    ]);
    expect(index.map((e) => [e.id, e.status])).toEqual([
      ["PRFC-0001-module", "merged"],
      ["PRFC-0004-plugin-scope", "open"],
      ["PRFC-0025-module-pass", "draft"],
    ]);
    expect(index[1]!.prNumber).toBe(1229);
    expect(index[1]!.prTitle).toBe("docs(rfcs): draft RFC PRFC-0004 - plugin scope");
    expect(index[1]!.prHref).toBe("https://github.com/Prism-Shadow/penguin-harness/pull/1229");
    expect(index[2]!.prNumber).toBe(1560);
    expect(index[2]!.prHref).toBe("https://github.com/Prism-Shadow/penguin-harness/pull/1560");
    expect(rfcEntryShortTitle(index[2]!, "en")).toBe("Module Pass");
  });

  it("validates SemVer 2.0 RFC versions and identifies major RFC versions", () => {
    for (const v of [
      "v0.0.1",
      "v0.0.2",
      "v0.1.0",
      "v0.2.0",
      "v1.0.0",
      "v1.0.0-alpha.1",
      "v1.2.0",
      "v2.0.0",
    ]) {
      expect(isValidRfcSemver(v)).toBe(true);
    }
    for (const bad of ["v0.0.0", "v0.1", "v1", "1.0.0", "v01.0.0", "v1.0.0-01", ""]) {
      expect(isValidRfcSemver(bad)).toBe(false);
    }

    for (const major of [
      "v0.0.1",
      "v0.0.2",
      "v0.1",
      "v0.1.0",
      "v0.2",
      "v0.2.0",
      "v1",
      "v1.0.0",
      "v2",
      "v2.0.0",
      "v2.0.0+build.1",
    ]) {
      expect(isMajorRfcVersion(major)).toBe(true);
    }
    for (const nonMajor of ["v0.0.0", "v0.1.2", "v1.0.0-alpha.1", "v1.1.0", "v1.2.0", "v2.3.0"]) {
      expect(isMajorRfcVersion(nonMajor)).toBe(false);
    }

    expect(compareSemver("v1.0.0-rc.2", "v1.0.0-rc.10")).toBeLessThan(0);
    expect(compareSemver("v1.0.0-rc.10", "v1.0.0")).toBeLessThan(0);
    expect(compareRfcVersionTuple("v1.0.0-rc.2", "v1.0.0-rc.10")).toBeLessThan(0);
    expect(compareRfcVersionTuple("v1.0.0+20261120", "v2.0.0+20260101")).toBeLessThan(0);
    expect(
      extractRfcVersion(
        ["> **Rev**: v1.0.0-rc.2", "", "## Changes", "", "### v1.0.0-rc.10", "- Candidate 10"].join(
          "\n",
        ),
      ),
    ).toBe("v1.0.0-rc.10");
  });

  it("orders multiple major-version PRs by semantic version rather than PR number", () => {
    const index = buildRfcIndex({ "PRFC-0001-module.md": landedEn }, [
      {
        number: 1200,
        title: "docs(rfcs): PRFC-0001 v2.0.0",
        url: "https://github.com/Prism-Shadow/penguin-harness/pull/1200",
        status: "merged",
        baseRefName: "main",
        headRefOid: "sha-v2",
        rfcs: [
          {
            id: "PRFC-0001-module",
            number: "PRFC-0001",
            title: "PRFC-0001 Module",
            version: "v2.0.0+build.1",
          },
        ],
      },
      {
        number: 1500,
        title: "docs(rfcs): PRFC-0001 v1.0.0 backfill",
        url: "https://github.com/Prism-Shadow/penguin-harness/pull/1500",
        status: "merged",
        baseRefName: "main",
        headRefOid: "sha-v1",
        rfcs: [
          {
            id: "PRFC-0001-module",
            number: "PRFC-0001",
            title: "PRFC-0001 Module",
            version: "v1.0.0",
          },
        ],
      },
    ]);
    expect(index[0]!.prNumber).toBe(1200);
  });

  it("selects the last major version PR as main and collects non-main opening PRs as child editions", () => {
    const index = buildRfcIndex({ "PRFC-0003-plugin.md": landedPlugin }, [
      {
        number: 1228,
        title: "docs(rfcs): move the landed design RFCs into the repository",
        url: "https://github.com/Prism-Shadow/penguin-harness/pull/1228",
        status: "merged",
        baseRefName: "main",
        headRefOid: "sha1",
        rfcs: [
          {
            id: "PRFC-0003-plugin",
            number: "PRFC-0003",
            title: "PRFC-0003 Plugin",
            version: "v1.0.0",
          },
        ],
      },
      {
        number: 1480,
        title: "docs(rfcs): align PRFC-0003 to v1.1.0",
        url: "https://github.com/Prism-Shadow/penguin-harness/pull/1480",
        status: "merged",
        baseRefName: "main",
        headRefOid: "sha2",
        rfcs: [
          {
            id: "PRFC-0003-plugin",
            number: "PRFC-0003",
            title: "PRFC-0003 Plugin",
            version: "v1.1.0",
          },
        ],
      },
      {
        number: 1560,
        title: "feat: add module passes and verified reconfiguration semantics",
        url: "https://github.com/Prism-Shadow/penguin-harness/pull/1560",
        status: "draft",
        baseRefName: "main",
        headRefOid: "sha3",
        rfcs: [
          {
            id: "PRFC-0003-plugin",
            number: "PRFC-0003",
            title: "PRFC-0003 Plugin",
          },
        ],
      },
    ]);
    expect(index[0]!.prNumber).toBe(1228);
    expect(index[0]!.openEditions).toEqual([
      {
        number: 1560,
        title: "feat: add module passes and verified reconfiguration semantics",
        url: "https://github.com/Prism-Shadow/penguin-harness/pull/1560",
        status: "draft",
      },
    ]);
  });

  it("loads all landed RFC pairs into rfcEntries and preserves PR/edition metadata via buildRfcIndex", () => {
    const landedIds = rfcEntries.filter((e) => e.status === "merged").map((e) => e.id);
    expect(landedIds).toContain("PRFC-0001-module");
    expect(landedIds).toContain("PRFC-0003-plugin");
    expect(landedIds).toContain("PRFC-0014-workflow");
    expect(landedIds).toContain("PRFC-0019-rsi-toolkits");
    expect(landedIds).toContain("PRFC-0024-cli-modules");

    const sampleDocs = {
      "../../../../rfcs/PRFC-0001-module.md": landedEn,
      "../../../../rfcs/PRFC-0001-module.zh.md": landedZh,
    };
    const samplePrs: RfcPrRecord[] = [
      {
        number: 1228,
        title: "docs(rfcs): move landed RFCs",
        url: "https://github.com/Prism-Shadow/penguin-harness/pull/1228",
        status: "merged",
        baseRefName: "main",
        headRefOid: "sha-1228",
        rfcs: [
          {
            id: "PRFC-0001-module",
            number: "PRFC-0001",
            title: "PRFC-0001 Module",
            version: "v1.0.0",
          },
        ],
      },
      {
        number: 1560,
        title: "feat: add module passes and verified reconfiguration semantics",
        url: "https://github.com/Prism-Shadow/penguin-harness/pull/1560",
        status: "draft",
        baseRefName: "main",
        headRefOid: "sha-1560",
        rfcs: [
          {
            id: "PRFC-0001-module",
            number: "PRFC-0001",
            title: "PRFC-0001 Module",
            version: "v2.0.0",
          },
          {
            id: "PRFC-0025-module-pass",
            number: "PRFC-0025",
            title: "PRFC-0025 Module Pass",
            version: "v1.0.0",
          },
        ],
      },
    ];
    const built = buildRfcIndex(sampleDocs, samplePrs);
    const mod = built.find((e) => e.id === "PRFC-0001-module");
    expect(mod?.status).toBe("merged");
    expect(mod?.prNumber).toBe(1228);
    expect(mod?.openEditions?.map((p) => p.number)).toEqual([1560]);
    expect(built.find((e) => e.id === "PRFC-0025-module-pass")?.status).toBe("draft");
  });

  it("organizes landed RFCs and opening edition PRs into the tree view", () => {
    expect(rfcTree.map((n) => n.label)).toEqual(["Meta", "Modules & Plugins", "Harness"]);
    const collectIds = (nodes: readonly RfcTreeNode[]): string[] =>
      nodes.flatMap((n) => [...(n.entry ? [n.entry.id] : []), ...collectIds(n.children ?? [])]);
    const treeIds = collectIds(rfcTree);
    expect(treeIds).toHaveLength(rfcEntries.length);
    expect(new Set(treeIds)).toEqual(new Set(rfcEntries.map((e) => e.id)));

    const customTree = buildRfcTree(rfcEntries, { disallowUncategorized: true });
    expect(customTree).toHaveLength(3);
    expect(findUncategorizedRfcs(rfcEntries)).toEqual([]);
    const md = rfcIndexMarkdown("en");
    expect(md).toContain("- **Meta**");
    expect(md).toContain("- **Modules & Plugins**");
    expect(md).toContain("- **Harness**");
    expect(md).not.toContain("| --- |");
  });

  it("places PRFC-0027 under Modules & Plugins -> PRFC-0003 and rejects uncategorized RFCs in strict mode", () => {
    const categorizedPlugin = landedPlugin.replace(
      "- Start Date: 2026-09-02",
      "- Start Date: 2026-09-02\n- Category: Modules & Plugins",
    );
    const entries = buildRfcIndex({ "PRFC-0003-plugin.md": categorizedPlugin }, [
      record({
        number: 1957,
        status: "open",
        rfcs: [
          {
            id: "PRFC-0027-plugin-features",
            number: "PRFC-0027",
            title: "PRFC-0027 Plugin Features",
            category: "PRFC-0003",
          },
        ],
      }),
    ]);
    expect(findUncategorizedRfcs(entries)).toEqual([]);
    const tree = buildRfcTree(entries, { disallowUncategorized: true });
    const modulesGroup = tree.find((n) => n.key === "modules-and-plugins");
    const pluginNode = modulesGroup?.children?.find((n) => n.key === "PRFC-0003-plugin");
    expect(pluginNode?.children?.some((n) => n.key === "PRFC-0027-plugin-features")).toBe(true);

    expect(() =>
      buildRfcTree(
        [
          ...entries,
          {
            id: "PRFC-0099-orphan",
            number: "PRFC-0099",
            title: "PRFC-0099 Orphan",
            status: "open",
          },
        ],
        { disallowUncategorized: true },
      ),
    ).toThrow(/Uncategorized RFC/);
  });

  it("computes collapsible keys, descendant entry counts, and persists collapsed state", () => {
    const landedOnlyTree = buildRfcTree(
      rfcEntries
        .filter((e) => e.status === "merged")
        .map(({ openEditions: _editions, ...entry }) => entry),
    );
    expect(collapsibleRfcTreeKeys(landedOnlyTree)).toEqual([
      "meta",
      "modules-and-plugins",
      "PRFC-0001-module",
      "PRFC-0003-plugin",
      "harness",
      "agent",
      "PRFC-0014-workflow",
      "runtime",
      "distribution",
      "PRFC-0021-distros",
    ]);
    const keys = collapsibleRfcTreeKeys(rfcTree);
    expect(keys).toEqual(
      expect.arrayContaining([
        "meta",
        "modules-and-plugins",
        "PRFC-0001-module",
        "PRFC-0003-plugin",
        "harness",
        "agent",
        "runtime",
        "distribution",
      ]),
    );
    const groupCounts = rfcTree.map((n) => countRfcTreeDescendantEntries(n));
    expect(groupCounts.every((c) => c > 0)).toBe(true);
    expect(groupCounts.reduce((a, b) => a + b, 0)).toBe(rfcEntries.length);

    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    };

    const validSet = new Set(keys);
    expect([...readRfcTreeCollapsed(validSet, mockStorage)]).toEqual([]);
    writeRfcTreeCollapsed(["PRFC-0001-module", "runtime"], mockStorage);
    expect(store.get(RFC_TREE_COLLAPSED_STORAGE_KEY)).toBe('["PRFC-0001-module","runtime"]');
    expect([...readRfcTreeCollapsed(validSet, mockStorage)]).toEqual([
      "PRFC-0001-module",
      "runtime",
    ]);
    store.set(RFC_TREE_COLLAPSED_STORAGE_KEY, '["PRFC-0001-module","unknown-key",42]');
    expect([...readRfcTreeCollapsed(validSet, mockStorage)]).toEqual(["PRFC-0001-module"]);
  });

  it("resolves RFC entries by exact id, registered slug alias, or unique bare PRFC number", () => {
    expect(rfcEntryOf("PRFC-0024-cli-modules")?.id).toBe("PRFC-0024-cli-modules");
    expect(rfcEntryOf("PRFC-0024-cli-resolution")?.id).toBe("PRFC-0024-cli-modules");
    expect(rfcEntryOf("PRFC-0024")?.id).toBe("PRFC-0024-cli-modules");
    expect(rfcEntryOf("PRFC-0024-unknown-typo")).toBeUndefined();
    expect(rfcEntryOf("PRFC-9999-nonexistent")).toBeUndefined();
  });

  it("merges the language pair into one entry and skips non-PRFC files", () => {
    const index = buildRfcIndex({
      "PRFC-0001-module.md": landedEn,
      "PRFC-0001-module.zh.md": landedZh,
      "README.md": "# Design RFCs (PRFC)",
      "TEMPLATE.md": "# PRFC-NNNN Title",
    });
    expect(index).toHaveLength(1);
    expect(index[0]!.id).toBe("PRFC-0001-module");
    expect(index[0]!.title).toBe("PRFC-0001 Module");
    expect(index[0]!.titleZh).toBe("PRFC-0001 模块");
  });

  it("extracts short numbers, short titles, and locale-aware titles", () => {
    const entry = buildRfcIndex({
      "PRFC-0001-module.md": landedEn,
      "PRFC-0001-module.zh.md": landedZh,
    })[0]!;
    expect(shortRfcNumber("PRFC-0001")).toBe("0001");
    expect(shortRfcTitle("PRFC-0001 Module")).toBe("Module");
    expect(shortRfcTitle("PRFC-0024: CLI Modules")).toBe("CLI Modules");
    expect(shortRfcTitle("PRFC-0008 Telemetry: Let the System Itself Say")).toBe("Telemetry");
    expect(rfcEntryTitle(entry, "en")).toBe("PRFC-0001 Module");
    expect(rfcEntryTitle(entry, "zh")).toBe("PRFC-0001 模块");
    expect(rfcEntryShortTitle(entry, "en")).toBe("Module");
    expect(rfcEntryShortTitle(entry, "zh")).toBe("模块");
  });

  it("strips the leading H1 and language-switch link from the body Markdown", () => {
    const body = rfcBodyMarkdown(landedEn);
    expect(body).not.toContain("# PRFC-0001 Module");
    expect(body).not.toContain("[中文版]");
    expect(body).toContain("- Feature Name: `module`");
    expect(body).toContain("## Motivation");
  });

  it("builds previous/next pagination across the index and merged RFCs", () => {
    const fromIndex = rfcPagerFor("index", "en", "RFC index");
    expect(fromIndex.prev).toBeUndefined();
    expect(fromIndex.next?.href).toBe("/rfcs/PRFC-0001-module");
    const fromFirst = rfcPagerFor("PRFC-0001-module", "en", "RFC index");
    expect(fromFirst.prev).toEqual({ id: "index", href: "/rfcs", title: "RFC index" });
    expect(fromFirst.next?.href).toBe("/rfcs/PRFC-0002-hmr");
  });

  it("indexes sections for search, skips fenced code blocks, and highlights query match ranges", () => {
    const records = buildRfcSearchRecords("en", {
      title: "RFC index",
      body: [
        "Every design decision is recorded as an RFC.",
        "",
        "````md",
        "```sh",
        "## FakeFenceHeading",
        "unsearchable_fence_token_xyz",
        "```",
        "````",
        "",
        "## The RFCs",
        "",
        "Module and Plugin with `snake_case_identifier`.",
      ].join("\n"),
    });
    expect(searchRfcRecords(records, "FakeFenceHeading")).toEqual([]);
    expect(searchRfcRecords(records, "unsearchable_fence_token_xyz")).toEqual([]);
    expect(searchRfcRecords(records, "snake_case_identifier")).toHaveLength(1);
    const hits = searchRfcRecords(records, "module");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.some((h) => h.record.href === "/rfcs/PRFC-0001-module")).toBe(true);
    const ranges = findRfcSearchMatchRanges("PRFC-0001 Module system", "module");
    expect(ranges).toEqual([{ start: 10, end: 16 }]);
  });
});

describe("RFC page header", () => {
  const entry = buildRfcIndex({ "PRFC-0001-module.md": landedEn })[0]!;
  const records = [
    record({
      number: 1228,
      createdAt: "2026-10-19T23:53:39Z",
      mergedAt: "2026-10-23T04:39:18Z",
      rfcs: [{ id: "PRFC-0001-module", number: "PRFC-0001", title: "PRFC-0001 Module" }],
    }),
    record({
      number: 1600,
      status: "closed",
      createdAt: "2026-11-25T00:00:00Z",
      rfcs: [{ id: "PRFC-0001-module", number: "PRFC-0001", title: "PRFC-0001 Module" }],
    }),
    record({
      number: 1700,
      status: "draft",
      createdAt: "2026-11-20T08:00:00Z",
      rfcs: [{ id: "PRFC-0001-module", number: "PRFC-0001", title: "PRFC-0001 Module" }],
    }),
    record({
      number: 1559,
      baseRefName: "feat/compile-module-pass",
      createdAt: "2026-11-14T06:51:41Z",
      mergedAt: "2026-11-24T08:17:46Z",
      rfcs: [{ id: "PRFC-0001-module", number: "PRFC-0001", title: "PRFC-0001 Module" }],
    }),
    record({
      number: 999,
      createdAt: "2026-11-28T00:00:00Z",
      rfcs: [{ id: "PRFC-0003-plugin", number: "PRFC-0003", title: "PRFC-0003 Plugin" }],
    }),
  ];

  it("reads the current version from ## Changes, not from a header line", () => {
    expect(rfcDocVersion(landedEn)).toBe("v1.1.0");
    expect(rfcDocVersion("# PRFC-0099 X\n\n> **Rev**: v9.0.0\n\n## Summary\n")).toBeUndefined();
    expect(rfcDocVersion("## Changes\n\n### v1.0.0\n\n### not-a-version\n\n### v1.0.1\n")).toBe(
      "v1.0.1",
    );
  });

  it("lists the request-for-comments PRs that edit the document, oldest first", () => {
    const prs = relatedRfcPrs(entry, records);
    expect(prs.map((pr) => [pr.number, pr.status])).toEqual([
      [1228, "merged"],
      [1559, "merged"],
      [1600, "closed"],
      [1700, "draft"],
    ]);
  });

  it("dates the document by the last related PR opened or merged into main, skipping closed ones", () => {
    const meta = rfcEntryMeta(entry, "en", records);
    expect(meta.version).toBe("v1.1.0");
    // #1559 merged into a feature branch, so it counts for the day it opened (2026-11-14);
    // the draft #1700 opened on 2026-11-20; the closed #1600 does not count.
    expect(meta.updatedAt).toBe("2026-11-20");
    expect(meta.prs).toHaveLength(4);
    expect(rfcEntryMeta(entry, "en", []).updatedAt).toBeUndefined();
  });

  it("every landed RFC computes its version and header fields without a committed PR snapshot", () => {
    const module = rfcEntryOf("PRFC-0001-module")!;
    const meta = rfcEntryMeta(module, "en");
    expect(meta.version).toMatch(/^v\d+\.\d+\.\d+/);
    expect(meta.fields?.some((f) => f.label === "Feature Name")).toBe(true);
    for (const landed of rfcEntries.filter((e) => e.status === "merged")) {
      expect(rfcEntryMeta(landed, "en").version).toMatch(/^v\d+\.\d+\.\d+/);
    }
  });
});

describe("RFC labels", () => {
  const { config } = loadConfig();
  it("a PR editing RFC documents gets only the single existing request-for-comments label", () => {
    expect(
      rfcLabelsFor({
        paths: ["rfcs/PRFC-0003-plugin.md", "rfcs/PRFC-0003-plugin.zh.md", "rfcs/README.md"],
        config: config.rfcs,
      }),
    ).toEqual(["request-for-comments"]);
    expect(
      rfcLabelsFor({ paths: ["rfcs/TEMPLATE.md", "packages/x.ts"], config: config.rfcs }),
    ).toEqual([]);
    expect(rfcNumbersInPaths(["rfcs/TEMPLATE.md", "packages/x.ts"], config.rfcs)).toEqual([]);
  });
});

describe("refreshRfcPrStatusCache", () => {
  const { config } = loadConfig();
  const baseTime = Date.parse("2026-11-20T00:00:00.000Z");
  const sampleCache = {
    updatedAt: new Date(baseTime).toISOString(),
    prs: [
      {
        number: 1228,
        title: "docs(rfcs): move the landed design RFCs into the repository",
        url: "https://github.com/Prism-Shadow/penguin-harness/pull/1228",
        status: "merged" as const,
        baseRefName: "main",
        headRefOid: "sha-merged",
        createdAt: "2026-10-19T23:53:39Z",
        mergedAt: "2026-10-23T04:39:18Z",
        closedAt: "2026-10-23T04:39:18Z",
        rfcs: [
          {
            id: "PRFC-0001-module",
            number: "PRFC-0001",
            title: "PRFC-0001 Module",
            version: "v1.0.0",
          },
        ],
      },
      {
        number: 1875,
        title: "docs(rfcs): add PRFC-0026 authorization specification",
        url: "https://github.com/Prism-Shadow/penguin-harness/pull/1875",
        status: "open" as const,
        baseRefName: "main",
        headRefOid: "sha-1875-old",
        createdAt: "2026-11-25T20:01:42Z",
        mergedAt: null,
        closedAt: null,
        rfcs: [
          {
            id: "PRFC-0026-authorization",
            number: "PRFC-0026",
            title: "PRFC-0026 Authorization",
            version: "v1.0.0",
          },
        ],
      },
    ],
  };

  it("reuses the cache without querying GitHub when younger than 24 hours", () => {
    const graphql = vi.fn();
    const result = refreshRfcPrStatusCache({
      cache: sampleCache,
      config,
      now: baseTime + MAX_AGE_MS - 1000,
      graphql,
    });
    expect(result.fetched).toBe(false);
    expect(result.cache).toBe(sampleCache);
    expect(graphql).not.toHaveBeenCalled();
  });

  it("after 24 hours, keeps merged PRs immutable and refreshes open/newly-merged request-for-comments PRs", () => {
    const pr = (over: Record<string, unknown>) => ({
      state: "MERGED",
      isDraft: false,
      baseRefName: "main",
      closedAt: null,
      mergedAt: null,
      files: { nodes: [] },
      ...over,
    });
    const graphql = vi.fn((query: string) => {
      if (query.includes("b_0:")) {
        return {
          repository: {
            b_0: { text: "# PRFC-0026 Authorization\n\n## Changes\n\n### v1.0.0\n" },
          },
        };
      }
      return {
        repository: {
          openPrs: {
            nodes: [
              pr({
                number: 1875,
                title: "docs(rfcs): add PRFC-0026 authorization specification",
                url: "https://github.com/Prism-Shadow/penguin-harness/pull/1875",
                state: "OPEN",
                isDraft: true,
                headRefOid: "sha-1875-new",
                createdAt: "2026-11-25T20:01:42Z",
                files: { nodes: [{ path: "rfcs/PRFC-0026-authorization.md" }] },
              }),
            ],
          },
          mergedPrs: {
            nodes: [
              pr({
                number: 1228,
                title: "docs(rfcs): move the landed design RFCs into the repository",
                url: "https://github.com/Prism-Shadow/penguin-harness/pull/1228",
                headRefOid: "sha-merged",
                createdAt: "2026-10-19T23:53:39Z",
                mergedAt: "2026-10-23T04:39:18Z",
                files: { nodes: [{ path: "rfcs/PRFC-0001-module.md" }] },
              }),
            ],
          },
          pr_1875: pr({
            number: 1875,
            title: "docs(rfcs): add PRFC-0026 authorization specification",
            url: "https://github.com/Prism-Shadow/penguin-harness/pull/1875",
            state: "OPEN",
            isDraft: true,
            headRefOid: "sha-1875-new",
            createdAt: "2026-11-25T20:01:42Z",
            files: { nodes: [{ path: "rfcs/PRFC-0026-authorization.md" }] },
          }),
        },
      };
    });
    const result = refreshRfcPrStatusCache({
      cache: sampleCache,
      config,
      now: baseTime + MAX_AGE_MS + 1000,
      graphql,
    });
    expect(result.fetched).toBe(true);
    expect(graphql).toHaveBeenCalledTimes(2);
    const listQuery = String(graphql.mock.calls[0]?.[0] ?? "");
    expect(listQuery).toContain('labels: ["request-for-comments", "rfc-revision"]');
    expect(listQuery).toContain("pr_1875: pullRequest(number: 1875)");
    expect(listQuery).not.toContain("pr_1228:");
    const blobQuery = String(graphql.mock.calls[1]?.[0] ?? "");
    expect(blobQuery).toContain("sha-1875-new:rfcs/PRFC-0026-authorization.md");
    expect(blobQuery).not.toContain("sha-merged");
    expect(result.cache.prs.map((p) => [p.number, p.status, p.rfcs.length])).toEqual([
      [1228, "merged", 1],
      [1875, "draft", 1],
    ]);
    expect(result.cache.prs[1]!.createdAt).toBe("2026-11-25T20:01:42Z");
    expect(result.cache.prs[1]!.rfcs[0]!.version).toBe("v1.0.0");
  });
});
