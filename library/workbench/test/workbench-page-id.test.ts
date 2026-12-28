/**
 * Page ID descriptor vs live-Page boundary (`WorkbenchService`):
 *
 * - A disabled or never-opened workbench is a descriptor, not a live Page: read-only `list()`,
 *   `one()`, and `describe()` must omit `pageId`, `known()` must not name it, and all must write zero `scope_id_reservations` rows (even
 *   across process restarts on the same `web.db`), and never write a `.page-id` file on disk.
 * - Live loaded Page minting, reuse, external removal, uninstall, agent release, and restart
 *   are exercised end-to-end against the real production `WorkbenchService` in
 *   `packages/server/test/workbenches.test.ts`.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { agentStateDir } from "@prismshadow/penguin-core";
import { DISABLED_MARKER, readFolder } from "../src/store.js";
import type { WorkbenchInfo } from "../src/workbench.js";
import { makeWorkbenchApp, uniqueUser, USER_HEADER } from "./route-app.js";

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
  await fs.writeFile(path.join(dir, DISABLED_MARKER), "");
}

describe("a disabled workbench descriptor does not mint Page IDs", () => {
  let root: string;
  let dbPath: string;
  let dir: string;

  beforeAll(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-workbench-pageid-"));
    dbPath = path.join(root, "web.db");
    dir = path.join(agentStateDir(root, PROJECT, AGENT), "workbenches", "demo");
    await writeSwitchedOffWorkbench(dir);
  });

  afterAll(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it("list(), one(), and describe() omit pageId and write zero reservations across restarts", async () => {
    const first = await makeWorkbenchApp({ users: [uniqueUser("owner")], root, dbPath });
    first.projects.create(PROJECT, "owner");
    first.projects.addAgent(PROJECT, AGENT);
    try {
      const listRes = await first.app.request(BASE, { headers: { [USER_HEADER]: "owner" } });
      expect(listRes.status).toBe(200);
      const [listed] = ((await listRes.json()) as { workbenches: WorkbenchInfo[] }).workbenches;
      expect(listed?.loadedAt).toBeNull();
      expect(listed?.pageId).toBeUndefined();
      expect(first.reservationCount()).toBe(0);

      const one = await first.workbenches.one(PROJECT, AGENT, "demo");
      expect(one?.loadedAt).toBeNull();
      expect(one?.pageId).toBeUndefined();
      expect(first.reservationCount()).toBe(0);

      const described = await first.workbenches.describe(PROJECT, AGENT, "demo");
      expect(described.pageId).toBeUndefined();
      expect(first.workbenches.known(PROJECT, AGENT)).toEqual([]);
      expect(first.reservationCount()).toBe(0);

      const entries = await fs.readdir(dir);
      expect(entries).not.toContain(".page-id");
      const folder = await readFolder(dir, "demo");
      expect(folder).not.toBeNull();
      expect("pageId" in (folder as object)).toBe(false);
    } finally {
      await first.removeRoot();
    }

    // Restarting on the same root + web.db and listing/looking up the disabled workbench again
    // must still write zero durable reservations.
    const second = await makeWorkbenchApp({
      users: [uniqueUser("owner")],
      root,
      dbPath,
      serverId: first.serverId,
    });
    second.projects.create(PROJECT, "owner");
    second.projects.addAgent(PROJECT, AGENT);
    try {
      const listRes = await second.app.request(BASE, { headers: { [USER_HEADER]: "owner" } });
      expect(listRes.status).toBe(200);
      const [listed] = ((await listRes.json()) as { workbenches: WorkbenchInfo[] }).workbenches;
      expect(listed?.pageId).toBeUndefined();
      expect((await second.workbenches.one(PROJECT, AGENT, "demo"))?.pageId).toBeUndefined();
      expect(second.reservationCount()).toBe(0);
    } finally {
      await second.removeRoot();
    }
  });
});
