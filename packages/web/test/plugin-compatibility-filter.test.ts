import { describe, expect, it } from "vitest";
import {
  filterCompatibleRows,
  isRowCompatible,
  rowCompatible,
  type PluginRow,
} from "@prismshadow/penguin-library-plugin/web";
import {
  marketRows,
  type MachineMarketData,
} from "@prismshadow/penguin-library-plugin/web/market-rows";
import { matchLivePage } from "../src/web-app/match-live-page";
import type { WebAppPage } from "../src/web-app/page-table";

function makeRow(name: string, penguin?: string[]): PluginRow {
  return {
    key: `module:@penguinharness/${name}`,
    name,
    category: "other",
    module: {
      specifier: `@penguinharness/${name}`,
      state: "none",
      shipped: false,
      entry: {
        name: `@penguinharness/${name}`,
        version: "0.1.0",
        description: name,
        authors: ["Prism Shadow"],
        license: "Apache-2.0",
        ...(penguin !== undefined ? { compatible: { penguin } } : {}),
      },
    },
  };
}

describe("Plugins page compatibility filter (display-only)", () => {
  const rows: PluginRow[] = [
    makeRow("always-ok"),
    makeRow("matches-rc", [">v0.2.20,<v0.2.21", ">=v0.2.22-rc.1,<v0.2.24"]),
    makeRow("future-only", [">=v0.3.0"]),
  ];

  it("hides incompatible plugins when compatibleOnly is true and counts them", () => {
    const filtered = filterCompatibleRows(rows, "0.2.22-rc.1", true);
    expect(filtered.rows.map((r) => r.name)).toEqual(["always-ok", "matches-rc"]);
    expect(filtered.hiddenCount).toBe(1);
  });

  it("reveals all plugins when the user removes the compatibility filter", () => {
    const unfiltered = filterCompatibleRows(rows, "0.2.22-rc.1", false);
    expect(unfiltered.rows.map((r) => r.name)).toEqual(["always-ok", "matches-rc", "future-only"]);
    expect(unfiltered.hiddenCount).toBe(1);
    expect(isRowCompatible(rows[2]!, "0.2.22-rc.1")).toBe(false);
    expect(rowCompatible(rows[1]!)).toEqual({
      penguin: [">v0.2.20,<v0.2.21", ">=v0.2.22-rc.1,<v0.2.24"],
    });
  });

  it("does not apply a newer index entry's compatibility to an older installed library release", () => {
    const row: PluginRow = {
      key: "library:demo",
      name: "demo",
      category: "other",
      library: {
        name: "demo",
        package: "@penguinharness/demo",
        version: "1.0.0",
        description: "Demo",
        source: "installed",
        skills: [],
        hooks: [],
        mcpServers: [],
      },
      module: {
        specifier: "@penguinharness/demo",
        state: "none",
        shipped: false,
        entry: {
          name: "@penguinharness/demo",
          version: "2.0.0",
          description: "Demo",
          authors: ["Prism Shadow"],
          license: "Apache-2.0",
          compatible: { penguin: [">=v0.3.0"] },
        },
      },
    };
    expect(rowCompatible(row)).toBeUndefined();
    expect(isRowCompatible(row, "0.2.22")).toBe(true);
  });

  it("filters per host before All-machines deduplication and filters remote machines by their own version", () => {
    const entry = {
      name: "@penguinharness/future",
      version: "1.0.0",
      description: "Future",
      authors: ["Prism Shadow"],
      license: "Apache-2.0",
      compatible: { penguin: [">=v0.3.0"] },
    };
    const remote: MachineMarketData = {
      machineId: "remote-1",
      label: "Remote",
      library: [],
      index: [entry],
      penguinVersion: "0.3.1",
      running: null,
      libraryLive: true,
      indexLive: true,
      runningLive: true,
    };
    const remoteOld: MachineMarketData = {
      ...remote,
      machineId: "remote-2",
      label: "Remote Old",
      penguinVersion: "0.2.20",
    };

    const allFiltered = marketRows(
      { all: true },
      { groups: [], tables: null, index: [entry], penguinVersion: "0.2.20" },
      [remote, remoteOld],
      null,
      { compatibleOnly: true },
    );
    expect(allFiltered.map((r) => r.origin?.machineId)).toEqual(["remote-1"]);

    const remoteOldRows = marketRows(
      { all: false, machineId: "remote-2" },
      { groups: [], tables: null, index: [entry], penguinVersion: "0.3.1" },
      [remote, remoteOld],
      null,
      { compatibleOnly: true },
    );
    expect(remoteOldRows).toEqual([]);
  });

  it("ranks runtime bare routes fairly with static bare/shell routes and decodes percent-encoded URLs", () => {
    const stub = (() => null) as unknown as WebAppPage["Component"];
    const makePage = (
      id: string,
      path: string,
      frame: "shell" | "bare",
      order: number,
    ): WebAppPage => ({
      id,
      key: id,
      path,
      frame,
      nav: "none",
      admin: false,
      released: true,
      order,
      Component: stub,
    });
    const pages: WebAppPage[] = [
      makePage("shell.plugins", "/plugins", "shell", 1),
      makePage("bare.app", "/app/:projectId/:agentId/:workbenchId", "bare", 2),
      makePage("bare.slug", "/:slug", "bare", 3),
      makePage("bare.report", "/app/tools/preview/report", "bare", 4),
      makePage("bare.cafe", "/café", "bare", 5),
    ];

    expect(matchLivePage(pages, { pathname: "/plugins" })?.id).toBe("shell.plugins");
    expect(matchLivePage(pages, { pathname: "/app/tools/preview/report" })?.id).toBe("bare.report");
    expect(matchLivePage(pages, { pathname: "/caf%C3%A9" })?.id).toBe("bare.cafe");
  });
});
