/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest";
import type { WorkbenchInfo } from "@prismshadow/penguin-server/api";
import {
  appPageTab,
  previewArchiveFor,
  workbenchAppPath,
  workbenchTabsOf,
  workbenchUiUrl,
} from "../src/lib/workbench-tabs";

const UI = "/api/projects/p/agents/a/workbenches/demo/ui";
const tab = (key: string, file: string) => ({
  id: `demo.${key}`,
  key,
  title: key,
  renderer: { iframe: { src: `${UI}/${file}` } },
});

const info = (over: Partial<WorkbenchInfo>): WorkbenchInfo => ({
  id: "demo",
  name: "Demo",
  version: "1.0.0",
  revision: "abcdef012345",
  uiRev: "0123456789ab",
  tabs: [tab("board", "index.html")],
  loadedAt: "2026-08-30T00:00:00Z",
  error: null,
  hints: [],
  ...over,
});

describe("workbench pages", () => {
  it("keeps a file renderer in the preview and a normal tab in the launcher", () => {
    const reader = { ...tab("sheet", "sheet.html"), readExtensions: ["csv", "tsv"] };
    const list = [info({ tabs: [reader, tab("board", "index.html")] })];
    expect(workbenchTabsOf(list).map((t) => t.key)).toEqual(["board"]);
    expect(workbenchTabsOf(list, null, "csv").map((t) => t.key)).toEqual(["sheet"]);
    expect(workbenchTabsOf(list, "peer", "tsv")[0]?.machineId).toBe("peer");
    expect(workbenchTabsOf(list, null, "png")).toEqual([]);
  });

  it("offers one pinned file preview only after checking the Agent's existing workbenches", () => {
    const csv = {
      name: "csv-preview",
      title: "Tables",
      readExtensions: ["csv", "tsv"],
      url: "https://example.org/csv.zip",
      bytes: 42,
      integrity: "sha384-" + "A".repeat(64),
    };
    expect(previewArchiveFor("tsv", [], [csv])).toBe(csv);
    expect(previewArchiveFor("csv", undefined, [csv])).toBeUndefined();
    expect(previewArchiveFor("gif", [], [csv])).toBeUndefined();
    expect(previewArchiveFor("csv", [], [csv, { ...csv, name: "another" }])).toBeUndefined();
    const disabled = info({ id: csv.name, enabled: false, tabs: [] });
    const reader = info({ tabs: [{ ...tab("table", "index.html"), readExtensions: ["csv"] }] });
    expect(previewArchiveFor("csv", [disabled], [csv])).toBeUndefined();
    expect(previewArchiveFor("csv", [reader], [csv])).toBeUndefined();
  });

  it("shows one page per contribution, keeping the workbench's load error", () => {
    const tabs = workbenchTabsOf([
      info({
        tabs: [tab("board", "index.html"), { ...tab("stats", "stats.html"), titleZh: "统计" }],
      }),
      info({ id: "headless", tabs: [] }),
      info({ id: "broken", error: "module tree rejected" }),
    ]);
    expect(tabs.map((t) => t.tabId)).toEqual(["demo/board", "demo/stats", "broken/board"]);
    expect(tabs[1]).toMatchObject({ key: "stats", titleZh: "统计", src: `${UI}/stats.html` });
    expect(tabs[2]!.error).toBe("module tree rejected");
  });

  it("shows no page for a tab an older machine lists without an iframe, and keeps the others", () => {
    // A 0.2.19 or 0.2.20 machine lists its in-repo Self-Evolution Workbench with the retired
    // `builtin` renderer: nothing here can draw it, so it is left out.
    const retired = {
      id: "benchmark.main",
      key: "main",
      title: "Self-Evolution Workbench",
      renderer: { builtin: "SelfEvolutionWorkbench" },
    } as unknown as WorkbenchInfo["tabs"][number];
    const tabs = workbenchTabsOf([info({ id: "benchmark", tabs: [retired] }), info({})], "m-1");
    expect(tabs.map((t) => t.tabId)).toEqual(["demo/board"]);
  });

  it("serves the page of a machine's workbench through that machine, and says which", () => {
    // A Session on a machine runs a copy of the Agent there, and the workbenches it built live in
    // that copy: the page is fetched through the machine's connection, and every later call
    // about it has to go the same way.
    const [local] = workbenchTabsOf([info({})]);
    expect(local).toMatchObject({ machineId: null, src: `${UI}/index.html` });
    const [remote] = workbenchTabsOf([info({})], "m-1");
    expect(remote).toMatchObject({ machineId: "m-1", src: `/server/m-1${UI}/index.html` });
    expect(workbenchAppPath("p", "a", "demo", "board", "m-1")).toBe(
      "/app/p/a/demo/board?machine=m-1",
    );
  });

  it("carries no icon to a page: a page is its key, its titles and its URL", () => {
    // The server may fill a tab's icon in (it is the app's icon for installing); the window's
    // title bar draws the app's own icon instead.
    const [t] = workbenchTabsOf([
      info({
        tabs: [{ ...tab("board", "index.html"), icon: { kind: "svg", data: "<svg/>" } } as never],
      }),
    ]);
    expect(t).not.toHaveProperty("icon");
  });

  it("keys the page URL on the UI revision so a changed UI reloads", () => {
    expect(workbenchUiUrl({ src: `${UI}/index.html`, uiRev: "0123456789ab" })).toBe(
      `${UI}/index.html?rev=0123456789ab`,
    );
  });

  it("names a full page by workbench and, optionally, tab", () => {
    expect(workbenchAppPath("p 1", "a", "demo")).toBe("/app/p%201/a/demo");
    expect(workbenchAppPath("p 1", "a", "demo", "stats")).toBe("/app/p%201/a/demo/stats");
    const tabs = workbenchTabsOf([
      info({ tabs: [tab("board", "index.html"), tab("stats", "stats.html")] }),
    ]);
    expect(appPageTab(tabs, "demo", undefined)?.key).toBe("board");
    expect(appPageTab(tabs, "demo", "stats")?.key).toBe("stats");
    expect(appPageTab(tabs, "demo", "nope")).toBeNull();
    expect(appPageTab(tabs, "gone", undefined)).toBeNull();
  });
});
