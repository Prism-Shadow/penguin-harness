/**
 * A Workbench's compiled output, kept from one start of the server to the next.
 *
 * Whether it was compiled is seen in its folder: a compile puts back `.harness/README.md`, which
 * each scenario deletes first, and a load of the kept output leaves the folder as it is.
 *
 * - Given a Workbench that loaded, when the server starts again, then the same output loads and
 *   the compiler is not asked.
 * - Given output changed by hand, with a forged record beside it, then it is compiled again and
 *   none of the forged code runs.
 * - Given a record cut short, or an output file missing, then it is compiled again.
 * - Given another compiler version at the next start, then it is compiled again; the start after
 *   that loads the new output.
 * - Given a page that no longer fits the page runtime, then the next start says so.
 * - Given a page made of the kit, then its hints are kept with the output; where they are missing or
 *   other code found them, the next start looks for them again, and does not compile.
 * - Given a Workbench that failed, or one that uses a package from its folder, then nothing is kept.
 * - Given the folder as a server leaves it that keeps output by a stamp in it and writes no record,
 *   then it is compiled again: same revision, no error, no new version.
 * - Given an explicit reload, then it is compiled.
 * - Given a record that cannot be written, then the Workbench loads all the same.
 * - Given a removed Workbench, then its record is gone.
 * - Given a Workbench removed while the list is made, then the list leaves it out.
 * - Given a file that can't be read for a moment, then it is read again, and the version holds it.
 * - Given a package.json that stays away, then the load fails and no version or record is written,
 *   the other Workbenches of the list answer, and it loads once the file is back; given another file that can't be read, then the Workbench loads and no version deletes it.
 */
import nodeFs from "node:fs";
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import git from "isomorphic-git";
import { afterEach, describe, expect, it, vi } from "vitest";
import { agentDir, agentStateDir } from "@prismshadow/penguin-core";
import type { WorkbenchInfo } from "../src/api/types.js";
import { addKit, webDistWithUiRuntime } from "./fixtures/workbench-runtime.js";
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
  requires: { host: { iface: "@prismshadow/penguin-server#WorkbenchHost", from: "Host" } },
  provides: { main: "@prismshadow/penguin-server#WorkbenchMain" },
  contributes: {},
  children: [],
};
const index = (answer: string, more = "") => `/// <reference no-default-lib="true" />
/// <reference lib="es2022" />
import type { WorkbenchPackage } from "@prismshadow/penguin-server/plugin";
${more}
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

// Bound before any test runs. A test past its time limit runs on beside its retry, so what the
// retry finds as `fs.readFile` may be the first try's spy: handing reads on to that never ends.
const realReadFile = fs.readFile.bind(fs);

describe("a Workbench's compiled output", { timeout: 60_000 }, () => {
  let t: TestApp | undefined;
  let root: string;
  let web: string | undefined;

  const dirOf = (id: string) => path.join(agentStateDir(root, PROJECT, AGENT), "workbenches", id);
  const recordOf = (id: string) =>
    path.join(agentDir(root, PROJECT, AGENT), "workbench-builds", `${id}.json`);

  async function start() {
    // The data root is this scenario's; the App's own temporary one goes with the App.
    const plugins = await testGitEnginePlugins();
    t = await createTestApp({ config: { root, ...(web ? { webDist: web } : {}) }, plugins });
    return apiClient(t.app, (await loginAdmin(t.app)).cookie);
  }
  const stop = async () => {
    await t?.cleanup();
    t = undefined;
  };
  async function write(id: string, files: Record<string, string>) {
    const all = {
      "package.json": JSON.stringify({
        name: id,
        type: "module",
        penguin: { modules: [MANIFEST] },
      }),
      ...files,
    };
    for (const [rel, text] of Object.entries(all)) {
      const file = path.join(dirOf(id), rel);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, text);
    }
  }
  const one = async (client: Awaited<ReturnType<typeof start>>, id: string) =>
    ((await (await client.get(`${BASE}?id=${id}`)).json()) as { workbenches: WorkbenchInfo[] })
      .workbenches[0]!;
  const answer = async (client: Awaited<ReturnType<typeof start>>, id: string) =>
    (await client.get(`${BASE}/${id}/api/x`)).json();
  const readmeOf = (id: string) => path.join(dirOf(id), ".harness", "README.md");
  const compiled = (id: string) =>
    fs.access(readmeOf(id)).then(
      () => true,
      () => false,
    );

  afterEach(async () => {
    await stop();
    web = undefined;
  });

  /** A Workbench loaded once by a server that has ended. */
  async function loadedOnce(id: string, files: Record<string, string>) {
    root = await makeTempRoot();
    await write(id, files);
    const info = await one(await start(), id);
    await stop();
    return { info, out: path.join(dirOf(id), ".build", info.revision, "index.js") };
  }

  it("loads again after a start without the compiler", async () => {
    const { info } = await loadedOnce("kept", { "index.ts": index('"kept"') });
    expect(info.error).toBeNull();
    await fs.rm(readmeOf("kept"));
    const client = await start();
    expect((await one(client, "kept")).error).toBeNull();
    expect(await answer(client, "kept")).toBe("kept");
    expect(await compiled("kept")).toBe(false);
  });

  it("looks again for the hints about its page, where none of this code's are kept", async () => {
    web = await webDistWithUiRuntime(await makeTempRoot());
    await addKit(web);
    root = await makeTempRoot();
    await write("hinted", {
      "index.ts": index('"hinted"'),
      "ui/index.html":
        '<!doctype html><html><head></head><body><script type="module" src="app.js"></script></body></html>',
      "ui/app.tsx":
        'import { Card } from "@prismshadow/penguin-kit";\nexport const App = () => <Card title="Tea"><div role="progressbar" /></Card>;\n',
    });
    const file = (info: WorkbenchInfo) =>
      path.join(dirOf("hinted"), ".build", info.revision, "ui", "__hints__.json");
    /** One start of the server: the hints it has in the end, and whether it had to look. */
    const hinted = async () => {
      await fs.rm(readmeOf("hinted"), { force: true });
      const client = await start();
      const first = await one(client, "hinted");
      expect(first.error).toBeNull();
      const found = () => one(client, "hinted").then((info) => info.pageHints);
      await expect.poll(found, { timeout: 20_000 }).toBeInstanceOf(Array);
      const hints = await found();
      await stop();
      return { info: first, looked: first.pageHints === null, hints };
    };
    const { info, hints, looked } = await hinted();
    expect(looked).toBe(true);
    expect(hints![0]).toContain('ui/app.tsx:2: role="progressbar" made by hand');
    expect(await hinted()).toMatchObject({ looked: false, hints });
    expect(await compiled("hinted")).toBe(false);

    await fs.rm(file(info));
    expect(await hinted()).toMatchObject({ looked: true, hints });
    await fs.writeFile(file(info), JSON.stringify({ by: "older code", hints: ["1. Gone."] }));
    expect(await hinted()).toMatchObject({ looked: true, hints });
    expect(await compiled("hinted")).toBe(false);
  });

  it("compiles over output changed by hand, whatever a record beside it says", async () => {
    const { out } = await loadedOnce("forged", { "index.ts": index('"honest forged"') });
    const forged = (await fs.readFile(out, "utf8")).replace("honest forged", "forged code");
    await fs.writeFile(out, forged);
    const record = JSON.parse(await fs.readFile(recordOf("forged"), "utf8")) as {
      files: Record<string, string>;
    };
    record.files["index.js"] = createHash("sha256").update(forged).digest("hex");
    for (const at of [path.dirname(out), path.dirname(path.dirname(out))]) {
      await fs.writeFile(path.join(at, "forged.json"), JSON.stringify(record));
    }
    const client = await start();
    expect((await one(client, "forged")).error).toBeNull();
    expect(await fs.readFile(out, "utf8")).toContain("honest forged");
    expect(await answer(client, "forged")).toBe("honest forged");
  });

  it("compiles again when the record is cut short or an output file is missing", async () => {
    const { out } = await loadedOnce("damaged", { "index.ts": index('"damaged"') });
    const whole = await fs.readFile(recordOf("damaged"), "utf8");
    await fs.writeFile(recordOf("damaged"), whole.slice(0, whole.length / 2));
    expect((await one(await start(), "damaged")).error).toBeNull();
    await stop();
    expect(await fs.readFile(recordOf("damaged"), "utf8")).toBe(whole);

    await fs.rm(out);
    const client = await start();
    expect((await one(client, "damaged")).error).toBeNull();
    expect(await answer(client, "damaged")).toBe("damaged");
    await fs.access(out);
  });

  it("takes over the output of a server that kept it by a stamp, with no new version", async () => {
    const { info, out } = await loadedOnce("stamped", { "index.ts": index('"stamped"') });
    // What that server compiled, and the stamp beside it.
    await fs.rm(recordOf("stamped"));
    await fs.appendFile(out, "// compiled by another server\n");
    await fs.writeFile(path.join(path.dirname(out), "stamp"), "f".repeat(64));
    const client = await start();
    const versions = async () =>
      ((await (await client.get(`${BASE}/stamped/history`)).json()) as { versions: unknown[] })
        .versions;
    const before = (await versions()).length;
    expect(await one(client, "stamped")).toMatchObject({ revision: info.revision, error: null });
    expect(await answer(client, "stamped")).toBe("stamped");
    expect(await versions()).toHaveLength(before);
    expect(await fs.readdir(path.dirname(out))).not.toContain("stamp");
    await fs.access(recordOf("stamped"));
  });

  it("does not keep a failed load, nor one that uses a package from its folder", async () => {
    await loadedOnce("broken", { "index.ts": index("nowhere") });
    await expect(fs.access(recordOf("broken"))).rejects.toThrow();

    const pkg = "node_modules/lantern";
    const { info } = await loadedOnce("own-package", {
      [`${pkg}/package.json`]: JSON.stringify({
        name: "lantern",
        version: "1.0.0",
        type: "module",
      }),
      [`${pkg}/index.d.ts`]: "export declare const wick: string;\n",
      [`${pkg}/index.js`]: 'export const wick = "lit";\n',
      "index.ts": index("wick", 'import { wick } from "lantern";'),
    });
    expect(info.error).toBeNull();
    await expect(fs.access(recordOf("own-package"))).rejects.toThrow();
    // The package changed under the same source: the next start hears of it.
    await fs.writeFile(
      path.join(dirOf("own-package"), pkg, "index.d.ts"),
      "export declare const other: string;\n",
    );
    expect((await one(await start(), "own-package")).error).toMatch(/^index\.ts:4:10 TS2305 /);
  });

  it("checks a page again when the page runtime is another one", async () => {
    web = await webDistWithUiRuntime(await makeTempRoot());
    const runtime = web;
    const page =
      'import { Button } from "@prismshadow/penguin-ui";\nexport const b = <Button variant="primary">x</Button>;\n';
    const { info } = await loadedOnce("page", {
      "index.ts": index('"page"'),
      "ui/index.html": "<!doctype html><html><head></head><body></body></html>",
      "ui/app.tsx": page,
    });
    expect(info.error).toBeNull();

    web = runtime;
    await fs.rm(readmeOf("page"));
    let client = await start();
    expect((await one(client, "page")).error).toBeNull();
    expect(await (await client.get(`${BASE}/page/ui/app.js`)).text()).toContain(
      "react/jsx-runtime",
    );
    expect(await compiled("page")).toBe(false);
    await stop();

    const types = path.join(
      runtime,
      "workbench-runtime/types/node_modules/@prismshadow/penguin-ui/index.d.ts",
    );
    const text = await fs.readFile(types, "utf8");
    await fs.writeFile(types, text.replace('"primary" | "secondary"', '"secondary"'));
    client = await start();
    expect((await one(client, "page")).error).toMatch(/^ui\/app\.tsx:2:\d+ TS2322 /);
  });

  it("compiles on an explicit reload", async () => {
    await loadedOnce("asked", { "index.ts": index('"asked"') });
    const client = await start();
    await one(client, "asked");
    await fs.rm(readmeOf("asked"));
    expect((await client.post(`${BASE}/asked/reload`)).status).toBe(200);
    expect(await compiled("asked")).toBe(true);
  });

  describe("when a file cannot be read", () => {
    const notes = { "index.ts": index('"before"'), "notes.txt": "what I know\n" };
    /** Runs `act` while the reads of `file` numbered by `fails` find nothing (the first is 1). */
    async function away<T>(file: string, fails: (n: number) => boolean, act: () => Promise<T>) {
      let reads = 0;
      const spy = vi
        .spyOn(fs, "readFile")
        .mockImplementation(((at: string, ...rest: []) =>
          at === file && fails(++reads)
            ? Promise.reject(Object.assign(new Error(`ENOENT: ${at}`), { code: "ENOENT" }))
            : realReadFile(at, ...rest)) as typeof fs.readFile);
      try {
        return await act();
      } finally {
        spy.mockRestore();
      }
    }
    async function edited(id: string) {
      await loadedOnce(id, notes);
      const client = await start();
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

    it("writes no version and no record when package.json stays away", async () => {
      const { client, last, reload } = await edited("no-package");
      const before = await last();
      const record = await fs.readFile(recordOf("no-package"), "utf8");
      const file = path.join(dirOf("no-package"), "package.json");
      await away(file, (n) => n >= 3, reload);
      expect(await last()).toEqual(before);
      expect(await fs.readFile(recordOf("no-package"), "utf8")).toBe(record);
      expect((await reload()).status).toBe(200);
      expect(await answer(client, "no-package")).toBe("after");
      expect((await last()).files).toEqual(all("no-package"));
    });

    it("lists the other Workbenches when one goes away during its load", async () => {
      root = await makeTempRoot();
      const ids = ["aaa", "bbb", "ccc"];
      for (const id of ids) await write(id, { "index.ts": index(JSON.stringify(id)) });
      const client = await start();
      const list = async () => {
        const res = await client.get(BASE);
        expect(res.status).toBe(200);
        const { workbenches } = (await res.json()) as { workbenches: WorkbenchInfo[] };
        return Object.fromEntries(workbenches.map((w) => [w.id, w.error]));
      };
      const file = path.join(dirOf("bbb"), "package.json");
      const during = await away(file, (n) => n >= 3, list);
      expect(during).toMatchObject({ aaa: null, ccc: null });
      expect(during.bbb).toContain("package.json");
      expect(await list()).toMatchObject({ aaa: null, bbb: null, ccc: null });
      expect(await answer(client, "bbb")).toBe("bbb");
    });

    it("answers with the error, then loads, when only the load missed the file", async () => {
      root = await makeTempRoot();
      await write("late", { "index.ts": index('"late"') });
      const client = await start();
      const file = path.join(dirOf("late"), "package.json");
      // Away for the load's four reads, and back when its manifest is read.
      const missed = await away(
        file,
        (n) => n >= 3 && n <= 6,
        () => one(client, "late"),
      );
      expect(missed.error).toContain("package.json");
      expect((await one(client, "late")).error).toBeNull();
      expect(await answer(client, "late")).toBe("late");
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
  });

  it("leaves out a Workbench that is removed while the list is made", async () => {
    root = await makeTempRoot();
    // The first one's code runs while it loads, and the second one's turn comes after it.
    const holdsUp = "await (globalThis as { whileListed?: () => Promise<void> }).whileListed?.();";
    await write("first", { "index.ts": index('"first"', holdsUp) });
    await write("second", { "index.ts": index('"second"') });
    const client = await start();
    let removed = 0;
    vi.stubGlobal("whileListed", async () => {
      removed = (await client.delete(`${BASE}/second`)).status;
    });
    try {
      const res = await client.get(BASE);
      expect(res.status).toBe(200);
      const { workbenches } = (await res.json()) as { workbenches: WorkbenchInfo[] };
      expect(removed).toBe(204);
      expect(workbenches.map((w) => w.id)).not.toContain("second");
      expect(workbenches.find((w) => w.id === "first")?.error).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
    await expect(fs.access(dirOf("second"))).rejects.toThrow();
    await expect(fs.access(recordOf("second"))).rejects.toThrow();
  });

  it("loads when the record cannot be written, and removes it with the Workbench", async () => {
    root = await makeTempRoot();
    await write("gone", { "index.ts": index('"gone"') });
    // A file where the records' folder goes: nothing can be written there.
    await fs.writeFile(path.dirname(recordOf("gone")), "");
    let client = await start();
    expect((await one(client, "gone")).error).toBeNull();
    expect(await answer(client, "gone")).toBe("gone");
    await stop();

    await fs.rm(path.dirname(recordOf("gone")));
    client = await start();
    await one(client, "gone");
    await fs.access(recordOf("gone"));
    expect((await client.delete(`${BASE}/gone`)).status).toBeLessThan(300);
    await expect(fs.access(recordOf("gone"))).rejects.toThrow();
  });
});
