/**
 * Which TypeScript compiler the server takes (plugin/typescript.ts): the one a push carried
 * before the one an installation holds, and never one whose default library files are missing
 * — a desktop package built without them resolved `typescript` and then failed every workbench
 * for want of `lib.es2022.full.d.ts`.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PluginHost } from "../src/host.js";
import { bindPluginPlatformPorts } from "../src/ports.js";
import {
  DEFAULT_LIBRARIES,
  TypeScriptUnavailable,
  compilerFile,
  nodeTypesFrom,
} from "../src/typescript.js";
import { getCachedPluginWebState } from "../src/web-compile.js";

/**
 * The compiler's pushed-assets base reads the assets dir through the ports; the server's
 * startup and platform entry points bind them, and a test binds its own: the assets dir stands
 * in as is.
 */
bindPluginPlatformPorts({
  unpackedAssetsDir: (dir) => dir,
  platformIfaceTable: { ifaces: {}, types: {} },
  isDevProfile: () => false,
});

describe("the compiler the server takes", () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-compiler-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  /** A place holding a compiler package, whole or with only its entry; answers what resolves from it. */
  const place = (name: string, libraries: readonly string[]) => {
    const lib = path.join(root, name, "node_modules", "typescript", "lib");
    fs.mkdirSync(lib, { recursive: true });
    fs.writeFileSync(
      path.join(lib, "..", "package.json"),
      JSON.stringify({ name: "typescript", main: "./lib/typescript.js" }),
    );
    fs.writeFileSync(path.join(lib, "typescript.js"), "module.exports = {};\n");
    for (const file of libraries) fs.writeFileSync(path.join(lib, file), "");
    return {
      base: () => path.join(root, name, "index.mjs"),
      entry: path.join(lib, "typescript.js"),
    };
  };
  const empty = (name: string) => {
    fs.mkdirSync(path.join(root, name), { recursive: true });
    return () => path.join(root, name, "index.mjs");
  };

  it("the pushed compiler comes first", () => {
    const pushed = place("pushed", DEFAULT_LIBRARIES);
    const installed = place("installed", DEFAULT_LIBRARIES);
    expect(fs.realpathSync(compilerFile([pushed.base, installed.base]))).toBe(
      fs.realpathSync(pushed.entry),
    );
  });

  it("a compiler without its default library is passed over", () => {
    const installed = place("installed", ["lib.es2022.d.ts"]);
    const pushed = place("pushed", DEFAULT_LIBRARIES);
    expect(fs.realpathSync(compilerFile([installed.base, pushed.base]))).toBe(
      fs.realpathSync(pushed.entry),
    );
  });

  it("names what each place lacked", () => {
    const installed = place("installed", []);
    const nowhere = empty("nowhere");
    const failing = () => {
      throw new Error("the archive could not be unpacked");
    };
    let thrown: unknown;
    try {
      compilerFile([failing, installed.base, nowhere]);
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(TypeScriptUnavailable);
    const message = (thrown as Error).message;
    expect(message).toContain("the archive could not be unpacked");
    expect(message).toContain(`has no ${DEFAULT_LIBRARIES[0]} beside it`);
    expect(message).toMatch(/nowhere.*Cannot find module 'typescript'/);
  });
});

describe("the compiler a plugin's web part is compiled with", () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-pushed-compiler-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  const write = (rel: string, content: string): string => {
    const file = path.join(root, ...rel.split("/"));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
    return file;
  };

  it("is the pushed one, though nothing in this process has asked for a compiler before", async () => {
    // The real compiler, which says when it is loaded from the push.
    const loaded = path.join(root, "loaded-from-the-push");
    const lib = "assets/node_modules/typescript/lib";
    write(`${lib}/../package.json`, `{ "name": "typescript", "main": "./lib/typescript.js" }`);
    write(
      `${lib}/typescript.js`,
      `require("node:fs").writeFileSync(${JSON.stringify(loaded)}, "");
       module.exports = require(${JSON.stringify(createRequire(import.meta.url).resolve("typescript"))});`,
    );
    for (const file of DEFAULT_LIBRARIES) write(`${lib}/${file}`, "");
    const web = new Map([
      [
        "index.html",
        `<script type="importmap">{ "imports": { "react/jsx-runtime": "/jsx.js" } }</script>`,
      ],
      [
        "types/node_modules/react/package.json",
        `{ "name": "react", "exports": { "./jsx-runtime": { "types": "./jsx-runtime.d.ts" } } }`,
      ],
      [
        "types/node_modules/react/jsx-runtime.d.ts",
        "export namespace JSX { interface Element {} }",
      ],
    ]);
    write("reader/package.json", `{ "name": "@acme/reader", "browser": "./src/web.ts" }`);
    write("reader/ifaces.json", `{ "ifaces": {}, "types": {}, "modules": {} }`);
    write("reader/src/web.ts", "export const answer: number = 42;\n");
    const host = new PluginHost();
    host.use({
      specifier: "@acme/reader",
      file: write("reader/index.js", "export default {};\n"),
      modules: [],
      replaces: [],
    });

    const { manifest } = await getCachedPluginWebState(
      host,
      { kind: "mem", files: new Map([...web].map(([rel, text]) => [rel, Buffer.from(text)])) },
      path.join(root, "cache"),
      path.join(root, "assets"),
    );

    expect(manifest.unsatisfied).toEqual([]);
    expect(manifest.modules.map((module) => module.specifier)).toEqual(["@acme/reader"]);
    expect(fs.existsSync(loaded)).toBe(true);
  }, 30_000);
});

describe("the Node declarations the server takes", () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-node-types-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  /** A place holding `@types/node` and `undici-types`; `declarations` false keeps the manifests only. */
  const place = (name: string, declarations: boolean) => {
    const modules = path.join(root, name, "node_modules");
    for (const pkg of ["@types/node", "undici-types"]) {
      const dir = path.join(modules, pkg);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        path.join(dir, "package.json"),
        JSON.stringify({ name: pkg, types: "index.d.ts" }),
      );
      if (declarations) fs.writeFileSync(path.join(dir, "index.d.ts"), "export {};\n");
    }
    return {
      base: () => path.join(root, name, "index.mjs"),
      types: path.join(modules, "@types"),
    };
  };

  it("a complete copy is taken", () => {
    const whole = place("whole", true);
    expect(fs.realpathSync(nodeTypesFrom([whole.base])!)).toBe(fs.realpathSync(whole.types));
  });

  it("a copy whose declarations were stripped is passed over for the next place", () => {
    const stripped = place("stripped", false);
    const whole = place("whole", true);
    expect(fs.realpathSync(nodeTypesFrom([stripped.base, whole.base])!)).toBe(
      fs.realpathSync(whole.types),
    );
  });

  it("answers null when no place has a complete copy", () => {
    const stripped = place("stripped", false);
    expect(nodeTypesFrom([stripped.base])).toBeNull();
  });
});
