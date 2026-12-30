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
 * - Given an explicit reload, then it is compiled.
 * - Given a record that cannot be written, then the Workbench loads all the same.
 * - Given a removed Workbench, then its record is gone.
 * - Given a Workbench that failed, or one that uses a package from its folder, then nothing is kept.
 * - Given an explicit reload, then it is compiled.
 * - Given a record that cannot be written, then the Workbench loads all the same.
 * - Given a removed Workbench, then its record is gone.
 */
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { agentDir, agentStateDir } from "@prismshadow/penguin-core";
import type { WorkbenchInfo } from "../src/api/types.js";
import { addKit, webDistWithUiRuntime } from "./fixtures/workbench-runtime.js";
import { apiClient, createTestApp, loginAdmin, makeTempRoot } from "./helpers.js";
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

describe("a Workbench's compiled output", { timeout: 60_000 }, () => {
  let t: TestApp | undefined;
  let root: string;
  let web: string | undefined;

  const dirOf = (id: string) => path.join(agentStateDir(root, PROJECT, AGENT), "workbenches", id);
  const recordOf = (id: string) =>
    path.join(agentDir(root, PROJECT, AGENT), "workbench-builds", `${id}.json`);

  async function start() {
    // The data root is this scenario's; the App's own temporary one goes with the App.
    t = await createTestApp({ config: { root, ...(web ? { webDist: web } : {}) } });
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
