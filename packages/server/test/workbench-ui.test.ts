/**
 * Workbench pages written in TSX, checked and emitted by the server that serves them.
 *
 * - A valid page loads: the `.js` it compiled to is served where the HTML asks for it, and the
 *   HTML comes with the audio script first (the app's speaker and mute), then the page
 *   runtime's stylesheet and import map, relative to its folder.
 * - A page whose props no longer fit the runtime's types fails the load by file, line and
 *   column, and the pages that were serving keep serving — even on a reload of their own
 *   revision.
 * - After a start the page is served as it was compiled, unless the runtime's types changed: it is
 *   checked again then.
 * - A workbench without TSX is untouched: its HTML comes back as written but for the audio
 *   script first in its head, and its other files byte for byte.
 * - An import of a package the runtime does not provide, or of code outside `ui/`, is refused
 *   by name.
 * - A page that imports the component kit is sent the kit's stylesheet and the sheet of its own
 *   classes, loads the parts and icons it names and no more, and is checked against the kit's
 *   types; a page beside it that draws with the UI package is served as before.
 * - Such a page is answered before anybody looks for hints about it; they come afterwards, beside
 *   the build and in the status, with the part to write instead of what is made by hand. A page of
 *   the UI package gets none.
 * - Without a runtime, a TSX workbench fails saying where it looked, and a plain one loads.
 *
 * Loads go through `reload` rather than the listing, so no folder watcher reloads beside them.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { agentStateDir } from "@prismshadow/penguin-core";
import { WorkbenchBuilds } from "@prismshadow/penguin-library-workbench/builds";
import type { WorkbenchInfo } from "../src/api/types.js";
import { addKit, webDistWithUiRuntime } from "./fixtures/workbench-runtime.js";
import {
  apiClient,
  createTestApp,
  loginUser,
  makeTempRoot,
  pageAsWritten,
  provisionUser,
  restartTestApp,
} from "./helpers.js";
import type { TestApp } from "./helpers.js";

const PROJECT = "owner-ui";
const AGENT = "default_agent";
const BASE = `/api/projects/${PROJECT}/agents/${AGENT}/workbenches`;

const MANIFEST = {
  name: "Workbench",
  requires: { host: { iface: "penguin#WorkbenchHost", from: "Host" } },
  provides: { main: "penguin#WorkbenchMain" },
  contributes: {
    "WebModule.sessionTabs": [
      {
        id: "page.main",
        key: "main",
        title: "Page",
        renderer: { iframe: { src: "ui/index.html" } },
      },
    ],
  },
  children: [],
};

// The handler needs no DOM, and its declarations are the costliest part of a program.
const INDEX = `/// <reference no-default-lib="true" />
/// <reference lib="es2022" />
import type { WorkbenchPackage } from "@prismshadow/penguin-server/plugin";

export default {
  modules: {
    Workbench: {
      create() {
        return { api: { main: { async handle() { return { body: null }; } } } };
      },
    },
  },
} satisfies WorkbenchPackage;
`;

const HTML = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="app.js"></script>
  </body>
</html>
`;

const PAGE = `import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Button } from "@prismshadow/penguin-ui";

function App() {
  const [count, setCount] = useState(0);
  return <Button variant="primary" onClick={() => setCount(count + 1)}>Clicked {count}</Button>;
}

createRoot(document.getElementById("root")!).render(<App />);
`;

/** What a compiled page's `<head>` opens with, for a page `up` away from `sdk/`. */
const runtimeTags = (up: string) =>
  `<link rel="stylesheet" href="${up}sdk/ui/penguin-ui.css" data-penguin-ui>` +
  `<script type="importmap">{"imports":{` +
  `"@prismshadow/penguin-ui":"${up}sdk/ui/penguin-ui.js",` +
  `"react":"${up}sdk/ui/react.js",` +
  `"react/jsx-runtime":"${up}sdk/ui/react-jsx-runtime.js",` +
  `"react-dom":"${up}sdk/ui/react-dom.js",` +
  `"react-dom/client":"${up}sdk/ui/react-dom-client.js"}}</script>`;

/** The page as served, once it is seen to open its head with the audio script: without it. */
function pastAudio(served: string): string {
  expect(served.indexOf("<script data-penguin-audio>")).toBe(served.indexOf("<head>") + 6);
  return pageAsWritten(served);
}

async function writeWorkbench(root: string, id: string, files: Record<string, string>) {
  const dir = path.join(agentStateDir(root, PROJECT, AGENT), "workbenches", id);
  const all = {
    "package.json": JSON.stringify({ name: id, type: "module", penguin: { modules: [MANIFEST] } }),
    "index.ts": INDEX,
    ...files,
  };
  for (const [rel, text] of Object.entries(all)) {
    await fs.mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
    await fs.writeFile(path.join(dir, rel), text);
  }
  return dir;
}

async function ownerOf(t: TestApp) {
  const a = await provisionUser(t.app, "owner");
  const owner = apiClient(t.app, a.cookie);
  const created = await owner.post("/api/projects", { projectId: PROJECT, name: "ui" });
  expect(created.status, await created.text()).toBe(201);
  return owner;
}

async function reload(owner: ReturnType<typeof apiClient>, id: string): Promise<WorkbenchInfo> {
  const res = await owner.post(`${BASE}/${id}/reload`);
  expect(res.status).toBe(200);
  return ((await res.json()) as { workbench: WorkbenchInfo }).workbench;
}

// Every load runs the compiler, a page's program with the DOM's declarations.
describe("TSX pages", { timeout: 30_000 }, () => {
  let t: TestApp;
  let owner: ReturnType<typeof apiClient>;
  let web: string;
  let dir: string;
  let loaded: WorkbenchInfo;

  beforeAll(async () => {
    web = await webDistWithUiRuntime(await makeTempRoot());
    t = await createTestApp({ config: { webDist: web } });
    owner = await ownerOf(t);
    dir = await writeWorkbench(t.root, "board", {
      "ui/index.html": HTML,
      "ui/more/page.html": HTML,
      "ui/app.tsx": PAGE,
    });
    loaded = await reload(owner, "board");
  }, 30_000);
  afterAll(async () => {
    await t.cleanup();
  });

  it("serves a valid page's emitted code, and its HTML with the runtime's stylesheet and import map", async () => {
    expect(loaded.error).toBeNull();
    const app = await owner.get(`${BASE}/board/ui/app.js`);
    expect(app.status).toBe(200);
    expect(app.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    const emitted = await fs.readFile(
      path.join(dir, ".build", loaded.revision, "ui", "app.js"),
      "utf8",
    );
    expect(await app.text()).toBe(emitted);
    expect(emitted).toContain('from "react/jsx-runtime"');

    const index = await owner.get(`${BASE}/board/ui/index.html`);
    expect(index.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(pastAudio(await index.text())).toBe(
      HTML.replace("<head>", `<head>${runtimeTags("../")}`),
    );
    const nested = await owner.get(`${BASE}/board/ui/more/page.html`);
    expect(pastAudio(await nested.text())).toBe(
      HTML.replace("<head>", `<head>${runtimeTags("../../")}`),
    );

    // The runtime's types beside the handler's, which a new workbench still got first.
    await fs.access(path.join(dir, ".harness", "plugin.d.ts"));
    await fs.access(
      path.join(dir, ".harness", "ui", "node_modules", "@prismshadow", "penguin-ui", "index.d.ts"),
    );
  });

  it("fails a page whose props no longer fit, and keeps serving the pages that were", async () => {
    const before = await (await owner.get(`${BASE}/board/ui/app.js`)).text();
    // The server's runtime changed under a page that fit the old one: the same revision reloads.
    const types = path.join(
      web,
      "workbench-runtime",
      "types",
      "node_modules",
      "@prismshadow",
      "penguin-ui",
      "index.d.ts",
    );
    const original = await fs.readFile(types, "utf8");
    await fs.writeFile(types, original.replace('"primary" | "secondary"', '"secondary"'));
    try {
      const failed = await reload(owner, "board");
      expect(failed.revision).toBe(loaded.revision);
      expect(failed.error).toMatch(/^ui\/app\.tsx:7:18 TS2322 /);
      const status = JSON.parse(
        await fs.readFile(path.join(dir, ".build", "status.json"), "utf8"),
      ) as { ok: boolean; error: string };
      expect(status).toMatchObject({ ok: false, error: failed.error });
      const app = await owner.get(`${BASE}/board/ui/app.js`);
      expect(app.status).toBe(200);
      expect(await app.text()).toBe(before);
    } finally {
      await fs.writeFile(types, original);
    }
  });

  it(
    "serves the page after a start, and checks it again when the runtime's types changed",
    {
      timeout: 120_000,
    },
    async () => {
      const web = await webDistWithUiRuntime(await makeTempRoot());
      let t = await createTestApp({ config: { webDist: web }, durableDatabase: true });
      try {
        await ownerOf(t);
        const { cookie } = await loginUser(t.app, "owner", "password-123");
        const files = { "ui/index.html": HTML, "ui/app.tsx": PAGE };
        const dir = await writeWorkbench(t.root, "board", files);
        const { revision } = await reload(apiClient(t.app, cookie), "board");
        const emitted = path.join(dir, ".build", revision, "ui", "app.js");
        const { mtimeMs } = await fs.stat(emitted);

        t = await restartTestApp(t);
        const page = await apiClient(t.app, cookie).get(`${BASE}/board/ui/app.js`);
        expect(await page.text()).toBe(await fs.readFile(emitted, "utf8"));
        expect((await fs.stat(emitted)).mtimeMs).toBe(mtimeMs);

        const types = path.join(
          web,
          "workbench-runtime/types/node_modules/@prismshadow/penguin-ui/index.d.ts",
        );
        const text = await fs.readFile(types, "utf8");
        await fs.writeFile(types, text.replace('"primary" | "secondary"', '"secondary"'));
        t = await restartTestApp(t);
        const listed = await apiClient(t.app, cookie).get(`${BASE}?id=board`);
        const { workbenches } = (await listed.json()) as { workbenches: WorkbenchInfo[] };
        expect(workbenches[0]!.error).toMatch(/^ui\/app\.tsx:\d+:\d+ TS2322 /);
      } finally {
        await t.cleanup();
      }
    },
  );

  it("serves a workbench without TSX as written, but for the audio script first", async () => {
    const plain = await writeWorkbench(t.root, "plain", {
      "ui/index.html": HTML,
      "ui/app.js": 'document.body.append("plain");\n',
    });
    const info = await reload(owner, "plain");
    expect(info.error).toBeNull();
    const index = await owner.get(`${BASE}/plain/ui/index.html`);
    expect(pastAudio(await index.text())).toBe(
      await fs.readFile(path.join(plain, "ui", "index.html"), "utf8"),
    );
    const app = await owner.get(`${BASE}/plain/ui/app.js`);
    expect(Buffer.from(await app.arrayBuffer())).toEqual(
      await fs.readFile(path.join(plain, "ui", "app.js")),
    );
    await expect(fs.access(path.join(plain, ".harness", "ui"))).rejects.toThrow();
    await expect(fs.access(path.join(plain, ".build", info.revision, "ui"))).rejects.toThrow();
  });

  it("refuses by name a package the runtime does not provide, and code outside ui/", async () => {
    await writeWorkbench(t.root, "imports", {
      "ui/index.html": HTML,
      "ui/app.tsx":
        'import _ from "lodash";\nimport { shared } from "../shared.js";\n\nconsole.log(_, shared);\n',
      "shared.ts": "export const shared = 1;\n",
    });
    const { error } = await reload(owner, "imports");
    expect(error).toContain(
      "ui/app.tsx:1:15 imports 'lodash': a page imports files under ui/ by a relative path, and of packages only what this server provides: @prismshadow/penguin-ui, react, react/jsx-runtime, react-dom, react-dom/client",
    );
    expect(error).toContain("ui/app.tsx:2:24 imports '../shared.js': it is outside ui/");
  });
});

describe("TSX pages on a server without the page runtime", { timeout: 30_000 }, () => {
  let t: TestApp;

  afterAll(async () => {
    await t.cleanup();
  });

  it("fails a TSX workbench saying where the runtime was looked for, and loads a plain one", async () => {
    // The test configuration's Web App directory does not exist.
    t = await createTestApp();
    const owner = await ownerOf(t);
    await writeWorkbench(t.root, "board", { "ui/index.html": HTML, "ui/app.tsx": PAGE });
    await writeWorkbench(t.root, "plain", { "ui/index.html": HTML, "ui/app.js": "" });
    const { error } = await reload(owner, "board");
    expect(error).toContain("ui/ has TSX pages, but this server has no page runtime");
    expect(error).toContain(path.join(t.deps.config.webDist, "workbench-runtime", "manifest.json"));
    expect((await reload(owner, "plain")).error).toBeNull();

    // Malformed percent-encoding in ui/* must answer 404 rather than an unhandled URIError 500.
    const bad = await owner.get(`${BASE}/plain/ui/%E0%A4%A`);
    expect(bad.status).toBe(404);
    expect(await bad.json()).toMatchObject({ error: { code: "not_found" } });
  });
});

const KIT_PAGE = `import { createRoot } from "react-dom/client";
import { Card, type CardProps } from "@prismshadow/penguin-kit";
import { PlusIcon as Add } from "lucide-react";

const props: CardProps = { title: "Orders" };
createRoot(document.getElementById("root")!).render(
  <Card {...props} className="flex max-w-3xl w-1/2 sm:w-full md:w-64 2xl:w-96 text-quiet"><Add size={16} /></Card>,
);
`;

describe("pages that draw with the component kit", { timeout: 30_000 }, () => {
  let t: TestApp;
  let owner: ReturnType<typeof apiClient>;
  let dir: string;
  const get = async (rel: string) => {
    const res = await owner.get(`${BASE}/orders/${rel}`);
    return { status: res.status, text: await res.text() };
  };

  beforeAll(async () => {
    const web = await webDistWithUiRuntime(await makeTempRoot());
    await addKit(web);
    t = await createTestApp({ config: { webDist: web } });
    owner = await ownerOf(t);
    dir = await writeWorkbench(t.root, "orders", {
      "ui/index.html": HTML,
      "ui/app.tsx": KIT_PAGE,
      "ui/more/page.tsx":
        'import { Card } from "@prismshadow/penguin-kit";\nimport { XIcon } from "lucide-react";\nexport const more = <Card title="More" className="rotate-45"><XIcon /></Card>;\n',
    });
    expect((await reload(owner, "orders")).error).toBeNull();
  }, 30_000);
  afterAll(async () => {
    await t.cleanup();
  });

  it("links the kit's sheet and the page's own, and not the UI package's", async () => {
    const { text } = await get("ui/index.html");
    const links = [...text.matchAll(/<link [^>]*href="([^"]+)" data-penguin-ui>/g)];
    expect(links.map((link) => link[1])).toEqual(["../sdk/ui/penguin-kit.css", "__page__.css"]);
    const map = JSON.parse(/<script type="importmap">(.*?)<\/script>/.exec(text)![1]!) as {
      imports: Record<string, string>;
    };
    expect(map.imports).toMatchObject({
      react: "../sdk/ui/react.js",
      "react-dom/client": "../sdk/ui/page-root.js",
      "penguin-runtime/kit-parts/core.js": "../sdk/ui/kit-parts/core.js",
    });
  });

  it("names every module it will load, after the map and each once", async () => {
    const { text } = await get("ui/index.html");
    const named = [...text.matchAll(/<link rel="modulepreload" href="..\/sdk\/ui\/([^"]+)">/g)];
    expect(named.map((link) => link[1]).sort()).toEqual([
      "kit-chunks/chunk-ABCD1234.js",
      "kit-parts/core.js",
      "kit-parts/make-icon.js",
      "page-root.js",
    ]);
    expect(text.indexOf("importmap")).toBeLessThan(text.indexOf("modulepreload"));
  });

  it("loads the parts and the icons it names, and no more", async () => {
    const app = (await get("ui/app.js")).text;
    expect(app).toContain('import { Card } from "penguin-runtime/kit-parts/core.js"');
    expect(app).toContain('import { PlusIcon as Add } from "./__page__.icons.js"');
    expect(app).not.toMatch(/"(?:@prismshadow\/penguin-kit|lucide-react)"/);
    expect((await get("ui/more/page.js")).text).toContain('from "../__page__.icons.js"');
    const icons = (await get("ui/__page__.icons.js")).text;
    expect([...icons.matchAll(/export const (\w+)/g)].map((m) => m[1])).toEqual([
      "PlusIcon",
      "XIcon",
    ]);
  });

  it("serves the page's classes and the kit's in one order, a variant after what it changes", async () => {
    const { status, text } = await get("ui/__page__.css");
    expect(status).toBe(200);
    expect(text).toContain(".max-w-3xl");
    expect(text).toContain(".md\\:w-64");
    expect(text).toContain("var(--quiet)");
    // Only a file in a folder below names this one.
    expect(text).toContain(".rotate-45");
    const order = [".flex", ".w-1\\/2", ".sm\\:w-full", ".md\\:w-64", ".\\32 xl\\:w-96"].map(
      (name) => text.indexOf(name),
    );
    expect(order).not.toContain(-1);
    expect(order.slice(1)).toEqual(order.slice(1).toSorted((a, b) => a - b));
  });

  it("serves the kit's files, and none of the compiler's", async () => {
    expect((await get("sdk/ui/kit-parts/core.js")).status).toBe(200);
    expect((await get("sdk/ui/kit-classes/icons.json")).status).toBe(404);
    expect(
      (await get("sdk/ui/kit-types/node_modules/@prismshadow/penguin-kit/index.d.ts")).status,
    ).toBe(404);
  });

  it("lets a browser keep the files named by their bytes, and asks again for the rest", async () => {
    const cache = async (rel: string) =>
      (await owner.get(`${BASE}/orders/sdk/ui/${rel}`)).headers.get("cache-control");
    expect(await cache("kit-chunks/chunk-ABCD1234.js")).toContain("immutable");
    expect(await cache("kit-parts/core.js")).toBe("no-cache");
    expect(await cache("penguin-kit.css")).toBe("no-cache");
  });

  // It compiles a page and then waits for a second job behind that: alone on a busy machine it took
  // from 18 s to more than 30 s. The other cases here compile once or not at all.
  it("answers the load first, and then says what the page makes by hand", async () => {
    const byHand = await writeWorkbench(t.root, "byhand", {
      "ui/index.html": HTML,
      "ui/app.tsx": KIT_PAGE.replace("<Add size={16} />", '<div role="progressbar" />'),
    });
    const at = async () =>
      ((await (await owner.get(BASE)).json()) as { workbenches: WorkbenchInfo[] }).workbenches.find(
        (one) => one.id === "byhand",
      )!;
    const first = await reload(owner, "byhand");
    expect([first.error, first.pageHints]).toEqual([null, null]);
    await expect
      .poll(async () => (await at()).pageHints, { timeout: 90_000 })
      .toBeInstanceOf(Array);
    const { pageHints, hints, revision } = await at();
    expect(hints).toEqual([]);
    expect(pageHints![0]).toMatch(/^1\. ui\/app\.tsx:7: role="progressbar" made by hand\./);
    const read = async (rel: string) =>
      JSON.parse(await fs.readFile(path.join(byHand, ".build", rel), "utf8")) as unknown;
    await expect
      .poll(() => read("status.json"), { timeout: 10_000 })
      .toMatchObject({ error: null, pageHints });
    expect(await read(`${revision}/ui/__hints__.json`)).toMatchObject({ hints: pageHints });

    // Where nobody could look, it says so: no hints would pass for a page with nothing to mend.
    const looks = vi
      .spyOn(WorkbenchBuilds.prototype as unknown as { hints(): Promise<string[]> }, "hints")
      .mockRejectedValueOnce(new Error("it took too long"));
    await reload(owner, "byhand");
    await expect
      .poll(async () => (await at()).pageHints, { timeout: 90_000 })
      .toEqual([expect.stringMatching(/^Not looked for: it took too long\..* Reload/)]);
    expect(looks).toHaveBeenCalledOnce();
    looks.mockRestore();
  }, 120_000);

  it("refuses a prop the kit does not have, by file and line", async () => {
    const file = path.join(dir, "ui", "app.tsx");
    await fs.writeFile(file, KIT_PAGE.replace("className=", "tone="));
    try {
      expect((await reload(owner, "orders")).error).toMatch(/^ui\/app\.tsx:7:\d+ TS2322 /);
    } finally {
      await fs.writeFile(file, KIT_PAGE);
    }
  });

  it("leaves a page of the UI package as it was", async () => {
    await writeWorkbench(t.root, "board", { "ui/index.html": HTML, "ui/app.tsx": PAGE });
    const board = await reload(owner, "board");
    expect([board.error, board.pageHints]).toEqual([null, undefined]);
    const index = await owner.get(`${BASE}/board/ui/index.html`);
    expect(pastAudio(await index.text())).toBe(
      HTML.replace("<head>", `<head>${runtimeTags("../")}`),
    );
    expect((await owner.get(`${BASE}/board/ui/__page__.css`)).status).toBe(404);
  });
});
