/**
 * A Workbench loaded while one of its files can't be read: what its history says of that file,
 * seen in the Agent State repository itself.
 *
 * - Given a file that can't be read for a moment, then it is read again, and the version holds it.
 * - Given a package.json that stays away, then the load fails and no version is written.
 * - Given another file that can't be read, then the Workbench loads and no version deletes it.
 * - Given one of several Workbenches that goes away while the list loads, then the list, the
 *   switch for all of them and a look at that one still answer.
 */
import nodeFs from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import git from "isomorphic-git";
import { afterEach, describe, expect, it, vi } from "vitest";
import { agentDir, agentStateDir } from "@prismshadow/penguin-core";
import type { WorkbenchInfo } from "../src/api/types.js";
import {
  apiClient,
  createTestApp,
  loginAdmin,
  makeTempRoot,
  testGitEnginePlugins,
} from "./helpers.js";
import type { TestApp } from "./helpers.js";

const PROJECT = "default_project";
const AGENT = "default_agent";
const BASE = `/api/projects/${PROJECT}/agents/${AGENT}/workbenches`;

const MANIFEST = {
  name: "Workbench",
  requires: { host: { iface: "penguin#WorkbenchHost", from: "Host" } },
  provides: { main: "penguin#WorkbenchMain" },
  contributes: {},
  children: [],
};
const index = (answer: string) => `/// <reference no-default-lib="true" />
/// <reference lib="es2022" />
import type { WorkbenchPackage } from "@prismshadow/penguin-server/plugin";
export default {
  modules: {
    Workbench: {
      create() {
        return { api: { main: { async handle() { return { body: ${answer} }; } } } };
      },
    },
  },
} satisfies WorkbenchPackage;
`;

describe("a Workbench with a file that cannot be read", { timeout: 60_000 }, () => {
  let t: TestApp | undefined;
  let root: string;

  const dirOf = (id: string) => path.join(agentStateDir(root, PROJECT, AGENT), "workbenches", id);
  const stop = async () => {
    await t?.cleanup();
    t = undefined;
  };
  afterEach(stop);
  /** A server with one Workbench of these files. */
  async function start(id: string, files: Record<string, string>) {
    root = await makeTempRoot();
    const manifest = { name: id, type: "module", penguin: { modules: [MANIFEST] } };
    await fs.mkdir(dirOf(id), { recursive: true });
    for (const [rel, text] of Object.entries({
      "package.json": JSON.stringify(manifest),
      ...files,
    })) {
      await fs.writeFile(path.join(dirOf(id), rel), text);
    }
    t = await createTestApp({ config: { root }, plugins: await testGitEnginePlugins() });
    return apiClient(t.app, (await loginAdmin(t.app)).cookie);
  }
  const one = async (client: Awaited<ReturnType<typeof start>>, id: string) =>
    ((await (await client.get(`${BASE}?id=${id}`)).json()) as { workbenches: WorkbenchInfo[] })
      .workbenches[0]!;
  const answer = async (client: Awaited<ReturnType<typeof start>>, id: string) =>
    (await client.get(`${BASE}/${id}/api/x`)).json();
  const notes = { "index.ts": index('"before"'), "notes.txt": "what I know\n" };
  /** Runs `act` while the reads of `file` numbered by `fails` find nothing (the first is 1). */
  async function away<T>(file: string, fails: (n: number) => boolean, act: () => Promise<T>) {
    const readFile = fs.readFile;
    let reads = 0;
    const spy = vi
      .spyOn(fs, "readFile")
      .mockImplementation(((at: string, ...rest: []) =>
        at === file && fails(++reads)
          ? Promise.reject(Object.assign(new Error(`ENOENT: ${at}`), { code: "ENOENT" }))
          : readFile(at, ...rest)) as typeof fs.readFile);
    try {
      return await act();
    } finally {
      spy.mockRestore();
    }
  }
  async function edited(id: string) {
    const client = await start(id, notes);
    await one(client, id);
    await fs.writeFile(path.join(dirOf(id), "index.ts"), index('"after"'));
    const repo = path.join(agentDir(root, PROJECT, AGENT), "agent_state.git");
    const last = async () => {
      const [head] = await git.log({ fs: nodeFs, gitdir: repo, depth: 1 });
      const files = await git.listFiles({ fs: nodeFs, gitdir: repo, ref: head!.oid });
      return { oid: head!.oid, files: files.filter((f) => f.startsWith(`workbenches/${id}/`)) };
    };
    return { client, last, reload: async () => client.post(`${BASE}/${id}/reload`) };
  }
  const all = (id: string) =>
    ["index.ts", "notes.txt", "package.json"].map((f) => `workbenches/${id}/${f}`);

  it("reads it again, and the version holds every file", async () => {
    for (const name of ["package.json", "notes.txt"]) {
      const id = name === "notes.txt" ? "short-notes" : "short-package";
      const { client, last, reload } = await edited(id);
      const before = await last();
      const loadsRead = name === "package.json" ? 3 : 2;
      // The request reads the folder first (package.json twice); this is the load's own reading.
      const res = await away(path.join(dirOf(id), name), (n) => n === loadsRead, reload);
      expect(res.status).toBe(200);
      expect(await answer(client, id)).toBe("after");
      const after = await last();
      expect(after.oid).not.toBe(before.oid);
      expect(after.files).toEqual(all(id));
      await stop();
    }
  });

  it("writes no version when package.json stays away", async () => {
    const { client, last, reload } = await edited("no-package");
    const before = await last();
    const file = path.join(dirOf("no-package"), "package.json");
    expect((await away(file, (n) => n >= 3, reload)).status).toBe(404);
    expect(await last()).toEqual(before);
    expect((await reload()).status).toBe(200);
    expect(await answer(client, "no-package")).toBe("after");
    expect((await last()).files).toEqual(all("no-package"));
  });

  it("loads without another file, and writes no version that deletes it", async () => {
    const { client, last, reload } = await edited("no-notes");
    const before = await last();
    const file = path.join(dirOf("no-notes"), "notes.txt");
    await away(
      file,
      () => true,
      async () => {
        expect((await reload()).status).toBe(200);
        expect(await answer(client, "no-notes")).toBe("after");
        expect(await last()).toEqual(before);
      },
    );
    // Readable again, the folder is recorded whole.
    expect((await reload()).status).toBe(200);
    expect((await last()).files).toEqual(all("no-notes"));
  });

  it("lists the other Workbenches when one goes away during its load", async () => {
    const client = await start("bbb", { "index.ts": index('"bbb"') });
    for (const id of ["aaa", "ccc"]) await fs.cp(dirOf("bbb"), dirOf(id), { recursive: true });
    const file = path.join(dirOf("bbb"), "package.json");
    const ids = async (res: Response) => {
      expect(res.status).toBe(200);
      const { workbenches } = (await res.json()) as { workbenches: WorkbenchInfo[] };
      return workbenches.map((w) => w.id).filter((id) => /^(.)\1\1$/.test(id));
    };
    const during = <T>(act: () => Promise<T>) => away(file, (n) => n >= 3, act);

    expect(await during(async () => ids(await client.get(BASE)))).toEqual(["aaa", "ccc"]);
    expect(await during(async () => ids(await client.get(`${BASE}?id=bbb`)))).toEqual([]);
    await client.put(`${BASE}/enabled`, { enabled: false });
    const on = () => client.put(`${BASE}/enabled`, { enabled: true });
    expect(await during(async () => ids(await on()))).toEqual(["aaa", "ccc"]);
    expect(await ids(await client.get(BASE))).toEqual(["aaa", "bbb", "ccc"]);
    expect(await answer(client, "bbb")).toBe("bbb");
  });
});
