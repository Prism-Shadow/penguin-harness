/**
 * Which compiler builds a plugin's web part, on a server that runs while builds are pushed onto it.
 *
 * The program compiles web parts, and it outlives the pushes: the store keeps the assets of two
 * builds, and the compiler a build brought goes with its assets. Given a server that started on a
 * pushed build, whose compiler the plugin loader asked whether a plugin's interfaces still fit,
 * the web part is still compiled for a new Web App when that build's assets are gone.
 *
 * A file of its own, because a process keeps the compilers it has loaded.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { HotResources } from "@prismshadow/penguin-hmr";
import { loadPluginHost } from "../src/loader.js";
import { bindPluginPlatformPorts } from "../src/ports.js";
import { buildPluginWebState } from "../src/web-compile.js";
import { decorators, lower } from "./fixtures/plugin-fixtures.js";

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-web-after-push-"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function write(rel: string, content: string | Buffer | object): string {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const raw = typeof content === "string" || Buffer.isBuffer(content);
  fs.writeFileSync(file, raw ? content : JSON.stringify(content));
  return file;
}

const LOG = "@prismshadow/penguin-server#Log";
const method = { params: [], returns: { void: true as const } };

/** The platform's interfaces, where `Log` has gained a method since the plugin was built. */
bindPluginPlatformPorts({
  unpackedAssetsDir: (dir) => dir,
  platformIfaceTable: {
    ifaces: { [LOG]: { name: "Log", slots: {}, methods: { line: method, flush: method } } },
    types: {},
  },
  isDevProfile: () => false,
});

/** A Project's plugin that requires `Log` and has a web part; its entry file. */
function writePlugin(): string {
  write("reader/package.json", {
    name: "@acme/reader",
    type: "module",
    browser: "./src/web.ts",
  });
  write("reader/src/web.ts", "export const answer: number = 42;\n");
  write("reader/ifaces.json", {
    ifaces: { [LOG]: { name: "Log", slots: {}, methods: { line: method } } },
    types: {},
    modules: {
      Reader: {
        name: "Reader",
        requires: { log: { iface: LOG } },
        provides: {},
        contributes: {},
        children: [],
      },
    },
  });
  const entry = write(
    "reader/index.js",
    lower(`import { Module, Use } from ${JSON.stringify(decorators)};
           @Module() export class Reader { @Use() log!: unknown; }
           export default { modules: [Reader] };`),
  );
  write(
    "projects/p1/.project_config.toml",
    `models = []\n[plugins]\n${JSON.stringify(entry)} = "*"\n`,
  );
  return entry;
}

/** The store after a push that brought the compiler: its entry, and the libraries beside it. */
function pushBuildWithCompiler(): { dropAssets: () => void } {
  const compiler = path.dirname(createRequire(import.meta.url).resolve("typescript/package.json"));
  const files = fs
    .readdirSync(path.join(compiler, "lib"))
    .filter((name) => name === "typescript.js" || /^lib\..*\.d\.ts$/.test(name))
    .map((name) => `lib/${name}`);
  for (const rel of ["package.json", ...files]) {
    write(
      `hmr/store/assets/1/node_modules/typescript/${rel}`,
      fs.readFileSync(path.join(compiler, rel)),
    );
  }
  write("hmr/harness.json", { assets: { dir: "store/assets/1" } });
  return {
    dropAssets: () => fs.rmSync(path.join(root, "hmr/store/assets/1"), { recursive: true }),
  };
}

/** The Web App of a build. Its shared files have new names, so web parts are compiled anew. */
function writeWebApp(build: number): { kind: "dir"; dir: string } {
  const imports = JSON.stringify({ "react/jsx-runtime": `/assets/jsx-${build}.js` });
  const index = write(
    `web-${build}/index.html`,
    `<script type="importmap">{ "imports": ${imports} }</script>`,
  );
  write(`web-${build}/types/node_modules/react/package.json`, {
    name: "react",
    exports: { "./jsx-runtime": { types: "./jsx-runtime.d.ts" } },
  });
  write(
    `web-${build}/types/node_modules/react/jsx-runtime.d.ts`,
    "export namespace JSX { interface Element {} }",
  );
  return { kind: "dir", dir: path.dirname(index) };
}

it("a web part compiles after the assets of the build the server started on are gone", async () => {
  const plugin = writePlugin();
  const pushed = pushBuildWithCompiler();
  const host = await loadPluginHost(new HotResources(), root);
  expect([...host.entries().keys()]).toEqual([plugin]);

  pushed.dropAssets();
  const { manifest } = await buildPluginWebState(host, writeWebApp(2), path.join(root, "cache"));

  expect(manifest.unsatisfied).toEqual([]);
  expect(manifest.modules.map((module) => module.specifier)).toEqual([plugin]);
}, 30_000);
