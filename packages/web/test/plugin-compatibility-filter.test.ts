import { describe, expect, it } from "vitest";
import {
  filterCompatibleRows,
  isRowCompatible,
  rowCompatible,
  type PluginRow,
} from "@prismshadow/penguin-library-plugin/web";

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

  it("does not filter remote-machine rows against the local server version", () => {
    const remoteRow: PluginRow = {
      ...makeRow("remote-future", [">=v0.3.0"]),
      origin: { machineId: "remote-1", label: "Remote", live: true },
    };
    const filtered = filterCompatibleRows([remoteRow, rows[2]!], "0.2.22", true);
    expect(filtered.rows.map((r) => r.name)).toEqual(["remote-future"]);
    expect(filtered.hiddenCount).toBe(1);
  });
});
