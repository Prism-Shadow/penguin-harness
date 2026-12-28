/**
 * What `Workbenches.known` answers: the workbenches with a live Page, from memory. The Tasks page
 * names a Session's workbench with it, by the page id the Session records as its source.
 *
 * - Given an enabled workbench nobody has opened since the start, then it is not known, and asking
 *   neither loads it nor reserves an id.
 * - Given one that is opened, then it is known by its name and the id its listing carries, also
 *   while its folder cannot be reached, and to its own Agent only.
 * - Given a live one whose edit does not load, then it is still known by the same id.
 * - Given a live one that is switched off, or whose folder is seen to be gone, then it is not known.
 * - Given its output was kept by the last start, when it is opened again, then nothing is compiled
 *   and it is known by a fresh id.
 * - Given its folder goes away while a load is finishing, then that load publishes no Page.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { agentStateDir } from "@prismshadow/penguin-core";
import type { Workbenches } from "@prismshadow/penguin-library-workbench";
import { createTestApp, makeTempRoot } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const PROJECT = "default_project";
const AGENT = "default_agent";

const MANIFEST = {
  name: "Workbench",
  requires: { host: { iface: "penguin#WorkbenchHost", from: "Host" } },
  provides: { main: "penguin#WorkbenchMain" },
  contributes: {},
  children: [],
};
const SOURCE = `/// <reference no-default-lib="true" />
/// <reference lib="es2022" />
import type { WorkbenchPackage } from "@prismshadow/penguin-server/plugin";
export default {
  modules: {
    Workbench: {
      create() {
        return { api: { main: { async handle() { return { body: "ok" }; } } } };
      },
    },
  },
} satisfies WorkbenchPackage;
`;

describe("the workbenches a server knows", { timeout: 60_000 }, () => {
  let t: TestApp | undefined;

  const start = async (root: string): Promise<Workbenches> => {
    t = await createTestApp({ config: { root } });
    return t.deps.tree.api<Workbenches>("WorkbenchesModule", "Workbenches");
  };
  const reservations = () =>
    (t!.deps.db.prepare("SELECT COUNT(*) AS n FROM scope_id_reservations").get() as { n: number })
      .n;
  const write = async (root: string): Promise<string> => {
    const dir = path.join(agentStateDir(root, PROJECT, AGENT), "workbenches", "tickets");
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "Tickets", type: "module", penguin: { modules: [MANIFEST] } }),
    );
    await fs.writeFile(path.join(dir, "index.ts"), SOURCE);
    return dir;
  };

  afterEach(async () => {
    vi.restoreAllMocks();
    await t?.cleanup();
    t = undefined;
  });

  it("knows a workbench while its Page is live, and gives it a fresh id after a start", async () => {
    const root = await makeTempRoot();
    const dir = await write(root);
    let workbenches = await start(root);
    const known = () => workbenches.known(PROJECT, AGENT);

    expect(known()).toEqual([]);
    expect(reservations()).toBe(0);

    const opened = await workbenches.one(PROJECT, AGENT, "tickets");
    expect(opened?.error).toBeNull();
    const pageId = opened!.pageId!;
    const page = { id: "tickets", name: "Tickets", pageId };
    await fs.rename(dir, `${dir}.away`);
    expect(known()).toEqual([page]);
    await fs.rename(`${dir}.away`, dir);
    // Another Agent whose id starts the same has none of them.
    expect(workbenches.known(PROJECT, `${AGENT}2`)).toEqual([]);

    await fs.writeFile(path.join(dir, "index.ts"), `${SOURCE}nowhere;\n`);
    expect((await workbenches.reload(PROJECT, AGENT, "tickets")).error).toMatch(/nowhere/);
    expect(known()).toEqual([page]);
    await fs.writeFile(path.join(dir, "index.ts"), SOURCE);
    expect((await workbenches.reload(PROJECT, AGENT, "tickets")).error).toBeNull();
    expect(known()).toEqual([page]);
    expect(reservations()).toBe(1);

    await workbenches.setEnabled(PROJECT, AGENT, "tickets", false);
    expect(known()).toEqual([]);
    await workbenches.setEnabled(PROJECT, AGENT, "tickets", true);
    const [again] = known();
    expect(again?.pageId).not.toBe(pageId);

    await t!.cleanup();
    // A compile puts this file back; a load of the kept output does not.
    const readme = path.join(dir, ".harness", "README.md");
    await fs.rm(readme);
    workbenches = await start(root);
    expect(known()).toEqual([]);
    const reopened = await workbenches.one(PROJECT, AGENT, "tickets");
    await expect(fs.access(readme)).rejects.toThrow();
    expect(known()).toEqual([{ ...page, pageId: reopened!.pageId }]);
    expect([pageId, again?.pageId]).not.toContain(reopened!.pageId);

    await fs.rm(dir, { recursive: true });
    // The Agent's shipped workbenches are listed; of these, the ones with a live Page are known.
    const listed = await workbenches.list(PROJECT, AGENT);
    expect(listed.map((info) => info.id)).not.toContain("tickets");
    const live = listed.filter((info) => info.pageId !== undefined);
    expect(known()).toEqual(live.map(({ id, name, pageId }) => ({ id, name, pageId })));
  });

  it("publishes no Page for a folder that goes away while its load is finishing", async () => {
    const root = await makeTempRoot();
    const dir = await write(root);
    const workbenches = await start(root);
    const writeFile = fs.writeFile;
    let gone = false;
    vi.spyOn(fs, "writeFile").mockImplementation(async (file, ...rest) => {
      // The build's record, the last thing a load waits for before its Page is live.
      if (!gone && String(file).includes("workbench-builds")) {
        gone = true;
        await fs.rm(dir, { recursive: true });
        await expect(workbenches.describe(PROJECT, AGENT, "tickets")).rejects.toThrow();
      }
      return writeFile(file, ...rest);
    });
    expect(await workbenches.one(PROJECT, AGENT, "tickets")).toBeNull();
    expect(gone).toBe(true);
    expect(workbenches.known(PROJECT, AGENT)).toEqual([]);
    await expect(fs.access(dir)).rejects.toThrow();
  });
});
