/**
 * What the plugin market reads off its curation and the page's rows (library/plugin/src/web/
 * plugin-market.ts).
 *
 * - Given two packages of one bare name from two scopes, each row gets its own package's art and
 *   selection, never the other's.
 * - Given a remote index row with no icon of its own, it borrows the curation's icon, drawn as
 *   itself; a row with its own icon keeps it.
 * - "Selected first" puts the selected plugins first, in the curation's order, then the rest by
 *   title.
 * - Given a search that matches nothing in the tab on show, the tab reports how many it matches
 *   across every plugin; on All, or with no search, it reports none; a tab the grouping does not
 *   have reads as All.
 */
import { beforeEach, describe, expect, it } from "vitest";
import type {
  PluginIndexEntry,
  PluginItem,
  PluginMarketResponse,
} from "@prismshadow/penguin-server/api";
import type { PluginGroup, PluginRow } from "@prismshadow/penguin-library-plugin/web/plugin-groups";
import {
  ALL_TAB,
  artOf,
  isSelected,
  marketIcons,
  sortRows,
  tabRows,
} from "@prismshadow/penguin-library-plugin/web/plugin-market";
import { setActiveStrings, en } from "@prismshadow/penguin-web/internal";

beforeEach(() => {
  setActiveStrings(en);
});

function libraryRow(name: string, fields: Partial<PluginItem> = {}): PluginRow {
  return {
    key: `library:${name}`,
    name,
    category: "office-productivity",
    library: {
      name,
      package: `@penguinharness/${name}`,
      source: "builtin",
      version: "0.2.18",
      description: `${name} does things`,
      skills: [],
      hooks: [],
      mcpServers: [],
      ...fields,
    },
  };
}

/** A server module's row, as the index lists it. */
function moduleRow(specifier: string, entry: Partial<PluginIndexEntry> = {}): PluginRow {
  return {
    key: `module:${specifier}`,
    name: specifier.replace(/^@[^/]+\//, ""),
    category: "other",
    module: {
      specifier,
      entry: {
        name: specifier,
        description: `${specifier} module`,
        version: "1.0.0",
        license: "MIT",
        ...entry,
      } as PluginIndexEntry,
      state: "none",
      shipped: false,
    },
  };
}

const market = (fields: Partial<PluginMarketResponse>): PluginMarketResponse => ({
  hero: [],
  selected: [],
  art: {},
  source: "embedded",
  ...fields,
});

const names = (rows: readonly PluginRow[]) => rows.map((row) => row.name);
describe("a row's art and selection", () => {
  it("are its own package's, even when another scope publishes the same name", () => {
    const ours = libraryRow("notes");
    const theirs = moduleRow("@acme/notes");
    const curation = market({
      selected: ["@acme/notes"],
      art: { "@penguinharness/notes": { icon: { url: "/ours.png" } } },
    });
    expect(artOf(curation, ours)?.icon?.url).toBe("/ours.png");
    expect(artOf(curation, theirs)).toBeNull();
    expect(isSelected(curation, theirs)).toBe(true);
    expect(isSelected(curation, ours)).toBe(false);
    expect(artOf(null, ours)).toBeNull();
  });

  it("borrow the curation's icon only for a row without one, drawn as itself", () => {
    const art = { icon: { url: "/api/plugins/market/asset?path=x/icon.png" } };
    expect(marketIcons(moduleRow("@acme/studio"), art)).toEqual({
      colorIcon: { url: art.icon.url, tint: false },
    });
    const own = { url: "data:image/svg+xml,own", tint: true };
    expect(marketIcons(libraryRow("goal", { icon: own }), art)).toEqual({ icon: own });
    expect(marketIcons(moduleRow("@acme/studio"), null)).toEqual({});
    const colorIcon = { url: "/api/plugins/registry/color-icon?name=studio", tint: false };
    const row = moduleRow("@acme/studio", { colorIcon, icon: own });
    expect(marketIcons(row, art)).toEqual({ colorIcon, icon: own });
  });
});

describe("the market's order", () => {
  it("is the curation's selection first, then the rest by title", () => {
    const rows = ["humanizer", "a2ui", "goal", "studio"].map((name) => libraryRow(name));
    const selected = ["@penguinharness/goal", "@penguinharness/a2ui"];
    expect(names(sortRows(rows, (row) => row.name, selected))).toEqual([
      "goal",
      "a2ui",
      "humanizer",
      "studio",
    ]);
  });
});

describe("a tab under a search", () => {
  const goal = libraryRow("goal", { description: "Loop a session on an objective" });
  const a2ui = libraryRow("a2ui", { description: "Rich blocks in replies" });
  const sandbox = moduleRow("@acme/sandbox", { description: "A sandbox backend" });
  const listed = [goal, a2ui, sandbox];
  const sections: PluginGroup[] = [
    { id: "hooks", title: "Hooks", rows: [goal] },
    { id: "skills", title: "Skills", rows: [a2ui] },
    { id: "modules", title: "Server modules", rows: [sandbox] },
  ];

  it("that matches nothing in the tab reports how many it matches across every plugin", () => {
    const view = tabRows(sections, "hooks", listed, "blocks");
    expect(view).toEqual({ active: "hooks", rows: [], elsewhere: 1 });
  });

  it("reports nothing elsewhere on All, or without a search, and reads an unknown tab as All", () => {
    expect(tabRows(sections, null, listed, "nothing says this")).toMatchObject({
      active: ALL_TAB,
      rows: [],
      elsewhere: 0,
    });
    expect(tabRows(sections, "hooks", listed, "")).toMatchObject({ rows: [goal], elsewhere: 0 });
    expect(names(tabRows(sections, "by-colour", listed, "").rows)).toEqual(names(listed));
    expect(tabRows(sections, "by-colour", listed, "").active).toBe(ALL_TAB);
  });
});
