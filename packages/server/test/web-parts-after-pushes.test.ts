/**
 * The web part of an installed plugin on a server that stays up while builds are pushed onto it,
 * which is what a hot push is for. The program compiles web parts (app.ts, the static routes); a
 * push replaces the platform, the Web App and the assets, and the store keeps two sets of assets.
 *
 * Every push here brings a compiler, a changed asset and a Web App with other shared files.
 *
 * - The plugin has its web part after every push, also after the assets of the first are gone,
 *   when its web part is the first thing the program needs a compiler for.
 * - The same holds for a server that started on a pushed build, where the program's plugin loader
 *   has already asked that build's compiler whether the plugin's interfaces still fit.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { TestApp } from "./helpers.js";

let t: TestApp;
let cookie: string;
// Each server is a process of its own, with no compiler loaded yet.
beforeEach(() => void vi.resetModules());
afterEach(() => t.cleanup());

/** A server as the program starts it: the plugins first (boot.ts), then the platform. */
async function start(writeRoot: (root: string) => string): Promise<void> {
  const { createTestApp, loginAdmin } = await import("./helpers.js");
  const { HotResources } = await import("@prismshadow/penguin-hmr");
  const { PLUGINS_RESOURCE_ID } = await import("@prismshadow/penguin-library-plugin/host");
  const { loadPluginHost } = await import("@prismshadow/penguin-library-plugin/loader");
  const { ensurePluginPlatformPorts } = await import("../src/plugin/platform-ports.js");
  let plugins!: Awaited<ReturnType<typeof loadPluginHost>>;
  t = await createTestApp({
    beforeSeed: async (root) => {
      const plugin = writeRoot(root);
      ensurePluginPlatformPorts();
      plugins = await loadPluginHost(new HotResources(), root);
      expect([...plugins.entries().keys()]).toEqual([plugin]);
    },
  });
  t.deps.hmr.resources.register(PLUGINS_RESOURCE_ID, plugins);
  ({ cookie } = await loginAdmin(t.app));
}

const base64 = (content: string | Buffer) => Buffer.from(content).toString("base64");

/** The compiler as a push carries it: its entry, and the libraries it reads beside that. */
const compilerDir = path.dirname(createRequire(import.meta.url).resolve("typescript/package.json"));
const compiler = Object.fromEntries(
  ["package.json", ...fs.readdirSync(path.join(compilerDir, "lib")).map((name) => `lib/${name}`)]
    .filter((rel) => /^package\.json$|\/typescript\.js$|\/lib\..*\.d\.ts$/.test(rel))
    .map((rel) => [
      `node_modules/typescript/${rel}`,
      base64(fs.readFileSync(path.join(compilerDir, rel))),
    ]),
);

/** The least a pushed platform is: it boots, and leaves every route but the upgrade's to the program. */
const platform = (build: number) => `
const any = { strictParse: (doc) => ({ ok: true, value: doc ?? {} }), describe: () => ({ kind: "any" }) };
export const hotPlatform = {
  id: "build-${build}",
  iface: { kind: "iface", name: "platform", version: 1, context: any, methods: ["park", "info"], children: {}, migrations: {} },
  impl: { create: (ctx, context) => ({
    park: () => context,
    info: () => ({ impl: "build-${build}" }),
    http: (request) => new URL(request.url).pathname.startsWith("/api/hmr/")
      ? ctx.resources.claim("platform.hmrControl").endpoint(request)
      : null,
  }) },
  context: {},
};`;

async function push(build: number): Promise<void> {
  const body = {
    platform: platform(build),
    cli: `export async function cli() { return ${build}; }\n`,
    web: {
      files: {
        // Its shared files have hashed names, so web parts are compiled anew for each build.
        "index.html": base64(
          `<script type="importmap">{ "imports": { "react/jsx-runtime": "/assets/jsx-${build}.js" } }</script>`,
        ),
        "types/node_modules/react/package.json": base64(
          `{ "name": "react", "exports": { "./jsx-runtime": { "types": "./jsx-runtime.d.ts" } } }`,
        ),
        "types/node_modules/react/jsx-runtime.d.ts": base64(
          "export namespace JSX { interface Element {} }",
        ),
      },
    },
    assets: { files: { ...compiler, "prompt.md": base64(`the prompt of build ${build}`) } },
  };
  const res = await t.app.request("/api/hmr/upgrade", {
    method: "POST",
    headers: { cookie, "content-type": "application/gzip" },
    body: gzipSync(JSON.stringify(body), { level: 1 }),
  });
  expect(res.status, await res.clone().text()).toBe(200);
}

/** A Project that asks for a plugin with a web part and `requires` of the platform; its entry file. */
function writePlugin(root: string, requires: Record<string, { iface: string }>): string {
  const write = (file: string, content: string): string => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
    return file;
  };
  const dir = path.join(root, "reader");
  write(
    path.join(dir, "package.json"),
    `{ "name": "@acme/reader", "type": "module", "browser": "./src/web.ts" }`,
  );
  write(path.join(dir, "src/web.ts"), "export const answer: number = 42;\n");
  write(
    path.join(dir, "ifaces.json"),
    JSON.stringify({
      ifaces: Object.fromEntries(
        // The copies it was built against, from before the interfaces had any member.
        Object.values(requires).map(({ iface }) => [
          iface,
          { name: iface.split("#")[1], methods: {}, slots: {} },
        ]),
      ),
      types: {},
      modules: {
        Reader: {
          name: "Reader",
          requires,
          provides: {},
          contributes: {},
          children: [],
        },
      },
    }),
  );
  const entry = write(
    path.join(dir, "index.js"),
    `export class Reader {}
     Reader[Symbol.for("@prismshadow/penguin-core/kernel:meta")] = { name: "Reader", kind: "module" };
     Reader[Symbol.for("@prismshadow/penguin-core/kernel:fields")] = {
       use: new Map(${JSON.stringify(Object.keys(requires).map((name) => [name]))}),
       provide: new Set(), bind: new Map(),
     };
     export default { modules: [Reader] };`,
  );
  write(
    path.join(root, "projects", "reader-project", ".project_config.toml"),
    `models = []\n[plugins]\n${JSON.stringify(entry)} = "*"\n`,
  );
  return entry;
}

/** What the Web App is told about the plugins' web parts. */
async function webParts(): Promise<{ modules: string[]; unsatisfied: unknown[] }> {
  const res = await t.app.request("/assets/modules.json", { headers: { cookie } });
  const manifest = (await res.json()) as {
    modules: { specifier: string }[];
    unsatisfied: unknown[];
  };
  return {
    modules: manifest.modules.map((module) => module.specifier),
    unsatisfied: manifest.unsatisfied,
  };
}

async function expectWebPartAfterEachOf(builds: number[]): Promise<void> {
  for (const build of builds) {
    await push(build);
    expect(await webParts(), `after push ${build}`).toEqual({
      modules: [expect.stringContaining("reader")],
      unsatisfied: [],
    });
  }
}

it("a plugin keeps its web part, push after push", async () => {
  await start((root) => writePlugin(root, {}));

  await expectWebPartAfterEachOf([1, 2, 3]);
}, 60_000);

it("a server that started on a pushed build keeps it too", async () => {
  await start((root) => {
    const hmr = path.join(root, "hmr");
    for (const [rel, content] of Object.entries(compiler)) {
      const file = path.join(hmr, "store/assets/1", rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content, "base64");
    }
    fs.writeFileSync(path.join(hmr, "harness.json"), `{ "assets": { "dir": "store/assets/1" } }`);
    return writePlugin(root, { paths: { iface: "penguin#AgentPaths" } });
  });

  await expectWebPartAfterEachOf([2, 3]);
}, 60_000);
