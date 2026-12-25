/**
 * A workbench's in-memory page id (`WorkbenchService`), the value its Sessions record as their
 * source (`PageSource`) and its module `ctx` and `WorkbenchHost` expose.
 *
 * - A workbench receives a page id in memory (`page-YYYY-MM-DD-HH-mm-ss-<8 hex>`, minted with
 *   core's `formatPageId`), and nothing is written into its folder on disk (no `.page-id` file).
 * - The same workbench keeps its page id across repeated listings in the same process.
 * - Removing a workbench or releasing its Agent drops the in-memory page id so a folder recreated
 *   under the same id receives a fresh one.
 * - `known` answers the workbenches that have a page id, by name, and reads no folder: one nothing
 *   has listed yet is not there, and asking neither loads it nor gives it an id.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { agentStateDir, formatPageId } from "@prismshadow/penguin-core";
import { DISABLED_MARKER, readFolder } from "../src/store.js";
import type { WorkbenchInfo } from "../src/workbench.js";
import { makeWorkbenchApp, uniqueUser, USER_HEADER } from "./route-app.js";
import type { WorkbenchApp } from "./route-app.js";

const PROJECT = "owner-pageid";
const AGENT = "custom_agent";
const BASE = `/api/projects/${PROJECT}/agents/${AGENT}/workbenches`;

const MANIFEST = {
  name: "Workbench",
  requires: { host: { iface: "penguin#WorkbenchHost", from: "Host" } },
  provides: { main: "penguin#WorkbenchMain" },
  contributes: {},
  children: [],
};

async function writeSwitchedOffWorkbench(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, "package.json"),
    JSON.stringify({
      name: "Demo",
      version: "1.0.0",
      type: "module",
      penguin: { modules: [MANIFEST] },
    }),
  );
  await fs.writeFile(path.join(dir, "index.ts"), "export default { modules: {} };\n");
  // Switched off so listings exercise the in-memory page id without invoking the TS compiler.
  await fs.writeFile(path.join(dir, DISABLED_MARKER), "");
}

describe("a workbench's in-memory page id", () => {
  let t: WorkbenchApp;
  let dir: string;

  beforeAll(async () => {
    t = await makeWorkbenchApp({ users: [uniqueUser("owner")] });
    t.projects.create(PROJECT, "owner");
    t.projects.addAgent(PROJECT, AGENT);
    dir = path.join(agentStateDir(t.root, PROJECT, AGENT), "workbenches", "demo");
    await writeSwitchedOffWorkbench(dir);
  });

  afterAll(async () => {
    await t.removeRoot();
  });

  const list = async (): Promise<WorkbenchInfo[]> => {
    const res = await t.app.request(BASE, { headers: { [USER_HEADER]: "owner" } });
    expect(res.status).toBe(200);
    return ((await res.json()) as { workbenches: WorkbenchInfo[] }).workbenches;
  };

  it("mints a page id in memory and never writes a .page-id file into the folder", async () => {
    expect(formatPageId()).toMatch(/^page-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}-[0-9a-f]{8}$/);
    const [first] = await list();
    expect(first?.pageId).toMatch(/^page-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}-[0-9a-f]{8}$/);
    const [second] = await list();
    expect(second?.pageId).toBe(first?.pageId);

    const entries = await fs.readdir(dir);
    expect(entries).not.toContain(".page-id");
    const folder = await readFolder(dir, "demo");
    expect(folder).not.toBeNull();
    expect("pageId" in (folder as object)).toBe(false);
  });

  it("drops the page id when the workbench is removed or its Agent is deleted", async () => {
    const [before] = await list();
    const firstId = before!.pageId!;

    const del = await t.app.request(`${BASE}/demo`, {
      method: "DELETE",
      headers: { [USER_HEADER]: "owner" },
    });
    expect(del.status).toBe(204);
    await writeSwitchedOffWorkbench(dir);
    const [afterRemove] = await list();
    expect(afterRemove?.pageId).toMatch(/^page-/);
    expect(afterRemove?.pageId).not.toBe(firstId);

    const secondId = afterRemove!.pageId!;
    // Deleting an Agent releases its workbenches (the server's agent deletion calls the
    // service's releaseAgent); the release drops the in-memory page id, so a folder
    // recreated under the same id receives a fresh one.
    t.projects.removeAgent(PROJECT, AGENT);
    await t.workbenches.releaseAgent(PROJECT, AGENT);
    t.projects.addAgent(PROJECT, AGENT);
    await writeSwitchedOffWorkbench(dir);
    const [afterRelease] = await list();
    expect(afterRelease?.pageId).toMatch(/^page-/);
    expect(afterRelease?.pageId).not.toBe(secondId);
  });

  it("knows only the workbenches seen so far, without reading a folder", async () => {
    await t.workbenches.releaseAgent(PROJECT, AGENT);
    expect(t.workbenches.known(PROJECT, AGENT)).toEqual([]);
    expect(t.workbenches.known(PROJECT, AGENT)).toEqual([]);

    const [listed] = await list();
    // The folder is out of reach: the answer comes from memory.
    await fs.rename(dir, `${dir}.away`);
    expect(t.workbenches.known(PROJECT, AGENT)).toEqual([
      { id: "demo", name: "Demo", pageId: listed?.pageId },
    ]);
    // Another Agent whose id starts the same has none of them.
    expect(t.workbenches.known(PROJECT, `${AGENT}2`)).toEqual([]);
    await fs.rename(`${dir}.away`, dir);
  });
});
