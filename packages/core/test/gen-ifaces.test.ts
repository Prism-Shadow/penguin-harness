/**
 * `penguin-gen-ifaces`, the generator core publishes so a plugin package outside this repository
 * builds its `ifaces.json` the way the shipped plugins do. The host reads a plugin's
 * contributions out of that table without running the package, so the table must hold exactly
 * what the source wrote, and a value the generator cannot read as data must stop the build.
 *
 * - Given a package whose contributions are written out as literals, when it is built, its
 *   ifaces.json carries each contribution exactly as written, and names the package's modules.
 * - Given that package lists its own `typescript`, the generator compiles with that one.
 * - Given contributions that reference a constant, spread one, or use a shorthand property, the
 *   build fails naming the file, line and key of each, and no ifaces.json is written. The
 *   package has no `typescript` of its own, so this run also compiles with core's.
 * - Given a decorator whose whole meta is held in a constant, the build fails: read as a
 *   reference, its contributions would silently vanish from the table.
 * - Given a package whose program reaches another package's sources (a plugin compiled against
 *   its host's face through tsconfig paths), built with `--sources src`, its table holds its own
 *   modules and plugin declaration and none of the other package's classes, and a copy, under
 *   the host's key, of the host interface its module requires.
 * - Given the same program built without `--sources`, the other package's default export is not
 *   taken for this package's plugin declaration: the build passes and the declaration is its own.
 * - Given overlapping source projects, re-exports keep both package keys and a slot's
 *   code interface is present, including nested anonymous objects with methods.
 * - Given conflicting source aliases, generation refuses the ambiguous inputs without
 *   writing a table; an invalid tsconfig is also reported before any output is written.
 * - Given two targets with identically named modules, reading the other target's types
 *   does not put its runtime module into a table restricted to the configured roots.
 * - Given CLI contributions from its own package and the server, invoking generation
 *   from either package or repository root emits the same imports and command order.
 * - Given a host interface whose signatures name a template literal type, the build passes: the
 *   pattern projects as `string`, and a union holding it keeps its literal members and widens
 *   only the pattern.
 */
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { describeProblem } from "../src/kernel/check.js";
import { satisfies, show } from "../src/kernel/sig.js";

const BIN = fileURLToPath(new URL("../bin/gen-ifaces.mjs", import.meta.url));
const SOURCE = path.join("src", "index.ts");
/** A hook's budget for one generator run: a cold runner's first node spawn plus loading typescript. */
const SPAWN_BUDGET = 30_000;

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

/** A plugin package in a temp directory: its files, and a tsconfig over `src`. */
function plugin(files: Record<string, string>): string {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "gen-ifaces-")));
  dirs.push(dir);
  const all = {
    "package.json": JSON.stringify({ name: "@example/demo", version: "1.0.0", type: "module" }),
    // The meta is read off the syntax; without lib.d.ts a run takes a fraction of the time.
    "tsconfig.json": JSON.stringify({
      compilerOptions: { target: "es2022", module: "nodenext", noLib: true, types: [] },
      include: ["src"],
    }),
    ...files,
  };
  for (const [rel, text] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}

/** The package's build line, run in the package's directory. */
const build = (dir: string): SpawnSyncReturns<string> =>
  spawnSync(process.execPath, [BIN, "--project", "tsconfig.json", "--out", "ifaces.json"], {
    cwd: dir,
    encoding: "utf8",
  });

/** The 1-based line of the first source line containing `needle`. */
const lineOf = (source: string, needle: string): number =>
  source.split("\n").findIndex((line) => line.includes(needle)) + 1;

const HEADER = `import { Component } from "@prismshadow/penguin-core/plugin";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
`;

describe("a table built from overlapping source projects", () => {
  it("emits the same command table from the repository and package directories", () => {
    const component = (name: string) => `
declare function Component(meta: unknown): any;
@Component({ contributes: { "CliCommandsModule.commands": [{ id: "${name}" }] } })
export class ${name} {}
`;
    const dir = plugin({
      "tsconfig.json": JSON.stringify({
        compilerOptions: { target: "es2022", module: "nodenext", noLib: true, types: [] },
        include: ["packages/cli/src", "packages/server/src/cli"],
      }),
      "packages/cli/src/local.ts": component("LocalCommand"),
      "packages/server/src/cli/remote.ts": component("ServerCommand"),
    });
    const table = path.join(dir, "packages/cli/src/commands.ts");
    const args = [
      BIN,
      "--project",
      path.join(dir, "tsconfig.json"),
      "--out",
      path.join(dir, "ifaces.json"),
      "--components-out",
      table,
    ];
    const first = spawnSync(process.execPath, args, { cwd: dir, encoding: "utf8" });
    expect(first.status, first.stderr).toBe(0);
    const text = fs.readFileSync(table, "utf8");
    const second = spawnSync(process.execPath, args, {
      cwd: path.join(dir, "packages/cli"),
      encoding: "utf8",
    });
    expect(second.status, second.stderr).toBe(0);
    expect(fs.readFileSync(table, "utf8")).toBe(text);
    expect(text).toContain('from "@prismshadow/penguin-server/cli"');
    expect(text).toContain('from "./local.js"');
  });

  it("collects a target's modules while reading another target's types", () => {
    const dir = plugin({
      "src/index.ts": `
import type { Other } from "../other/index.js";
declare function Module(meta: unknown): any;
declare function Interface(): any;
@Module({ contributes: { "Example.items": [{ id: "selected" }] } })
export class SharedName {}
@Interface()
export abstract class Contract { abstract read(): Other }
`,
      "other/index.ts": `
declare function Module(meta: unknown): any;
@Module({ contributes: { "Example.items": [{ id: "other-target" }] } })
export class SharedName {}
export interface Other { value: string }
`,
    });
    const run = spawnSync(
      process.execPath,
      [BIN, "--project", "tsconfig.json", "--out", "ifaces.json", "--root-modules"],
      { cwd: dir, encoding: "utf8" },
    );
    expect(run.status, run.stderr).toBe(0);
    const table = JSON.parse(fs.readFileSync(path.join(dir, "ifaces.json"), "utf8"));
    expect(Object.keys(table.modules)).toEqual(["SharedName"]);
    expect(table.modules.SharedName.contributes).toEqual({ "Example.items": [{ id: "selected" }] });
    expect(
      table.types[table.ifaces["@example/demo#Contract"].methods.read.returns.data.$ref],
    ).toEqual({ value: "string" });
  });

  it("keeps re-exports and every interface reached through slot code", () => {
    const dir = plugin({
      "src/index.ts": 'export { Catalog, type CatalogSlots } from "../other/src/index.js";',
      "other/package.json": JSON.stringify({ name: "@example/other", type: "module" }),
      "other/tsconfig.json": JSON.stringify({ extends: "../tsconfig.json", include: ["src"] }),
      "other/src/index.ts": `
declare function Interface(): any;
interface Slot<D, C> { data: D; code: C }
interface Handler { invoke(): number }
@Interface()
export abstract class Catalog {
  abstract value(): { label: string; run(): number };
}
export interface CatalogSlots { commands: Slot<{ title: string }, Handler> }
`,
    });
    const run = spawnSync(
      process.execPath,
      [
        BIN,
        "--project",
        "tsconfig.json",
        "--project",
        "other/tsconfig.json",
        "--out",
        "ifaces.json",
      ],
      { cwd: dir, encoding: "utf8" },
    );
    expect(run.status, run.stderr).toBe(0);
    const table = JSON.parse(fs.readFileSync(path.join(dir, "ifaces.json"), "utf8"));
    const own = table.ifaces["@example/other#Catalog"];
    expect(own).toBeDefined();
    expect(table.ifaces).not.toHaveProperty("@example/demo#Catalog");
    expect(table.aliases).toBeUndefined();
    expect(own.methods.value.returns.object.run.fn.returns).toEqual({ data: "number" });
    const handler = table.ifaces[own.slots.commands.code.iface];
    expect(handler.methods.invoke.returns).toEqual({ data: "number" });
  });

  it.each(["alias", "config"])(
    "refuses an ambiguous or invalid %s before writing output",
    (kind) => {
      const dir = plugin({
        "src/index.ts": "export {};",
        "first.json": JSON.stringify({
          extends: "./tsconfig.json",
          compilerOptions: {
            paths: { "@example/dependency": ["./src/first.ts"] },
          },
        }),
        "second.json": JSON.stringify({
          extends: "./tsconfig.json",
          compilerOptions:
            kind === "alias"
              ? { paths: { "@example/dependency": ["./src/second.ts"] } }
              : { target: "invalid-target" },
        }),
      });
      const run = spawnSync(
        process.execPath,
        [BIN, "--project", "first.json", "--project", "second.json", "--out", "ifaces.json"],
        { cwd: dir, encoding: "utf8" },
      );
      expect(run.status).not.toBe(0);
      expect(run.stderr).toContain(kind === "alias" ? "conflicting paths" : "target");
      expect(fs.existsSync(path.join(dir, "ifaces.json"))).toBe(false);
    },
  );
});

describe("a plugin whose contributions are written out", () => {
  const source = `${HEADER}
@Component({
  contributes: {
    "PluginLibraryModule.skills": [
      { id: "demo.skill.notes", name: "notes", path: "skills/notes" },
    ],
    "PluginLibraryModule.hooks": [
      {
        id: "demo.hooks",
        version: "2026.11.04.1",
        path: "hooks",
        stop: [{ command: "stop.mjs", timeout: 60 }],
      },
    ] as const,
    "PluginLibraryModule.cards": [
      { id: "demo.card", title: "Demo", preinstall: false, quickStart: { prompt: "Take a note.", goal: true } },
    ],
  },
})
export class DemoPlugin {}

export default { modules: [DemoPlugin] } satisfies Plugin;
`;
  let dir: string;
  let run: SpawnSyncReturns<string>;
  beforeAll(() => {
    // The package's own compiler: the real one, leaving a mark when it is loaded.
    const realTypeScript = createRequire(import.meta.url).resolve("typescript");
    dir = plugin({
      [SOURCE]: source,
      "node_modules/typescript/package.json": JSON.stringify({
        name: "typescript",
        main: "index.js",
      }),
      "node_modules/typescript/index.js": `require("node:fs").writeFileSync(require("node:path").join(__dirname, "loaded"), "");
module.exports = require(${JSON.stringify(realTypeScript)});
`,
    });
    run = build(dir);
  }, SPAWN_BUDGET);

  it("builds an ifaces.json that carries each contribution as written and names the package's modules", () => {
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
    const table = JSON.parse(fs.readFileSync(path.join(dir, "ifaces.json"), "utf8"));
    expect(table.modules.DemoPlugin.contributes).toEqual({
      "PluginLibraryModule.skills": [
        { id: "demo.skill.notes", name: "notes", path: "skills/notes" },
      ],
      "PluginLibraryModule.hooks": [
        {
          id: "demo.hooks",
          version: "2026.11.04.1",
          path: "hooks",
          stop: [{ command: "stop.mjs", timeout: 60 }],
        },
      ],
      "PluginLibraryModule.cards": [
        {
          id: "demo.card",
          title: "Demo",
          preinstall: false,
          quickStart: { prompt: "Take a note.", goal: true },
        },
      ],
    });
    expect(table.plugin).toEqual({ modules: ["DemoPlugin"], replaces: [] });
  });

  it("is compiled with the typescript the package lists", () => {
    expect(fs.existsSync(path.join(dir, "node_modules/typescript/loaded"))).toBe(true);
  });
});

describe("a plugin whose contributions are not all written out", () => {
  const source = `${HEADER}
const SKILLS = [{ id: "demo.skill.notes", name: "notes", path: "skills/notes" }];
const setup = [{ key: "DOCS_TOKEN" }];
const card = { id: "demo.card" };
const WORKBENCHES = [{ id: "demo.workbench.board", name: "board", path: "workbenches/board" }];

@Component({
  contributes: {
    "PluginLibraryModule.skills": SKILLS,
    "PluginLibraryModule.mcpServers": [
      { id: "demo.mcp.docs", name: "docs", config: { command: "node" }, setup },
    ],
    "PluginLibraryModule.cards": [{ ...card, title: "Demo" }],
    "PluginLibraryModule.workbenches": [...WORKBENCHES],
  },
})
export class DemoPlugin {}

const META = { contributes: { "PluginLibraryModule.cards": [{ id: "other.card" }] } };

@Component(META)
export class OtherPlugin {}

export default { modules: [DemoPlugin, OtherPlugin] } satisfies Plugin;
`;
  let dir: string;
  let run: SpawnSyncReturns<string>;
  beforeAll(() => {
    dir = plugin({ [SOURCE]: source });
    run = build(dir);
  }, SPAWN_BUDGET);

  it("is refused, naming the file, line and key of each value, and no ifaces.json is written", () => {
    expect(run.status).toBe(1);
    const at = (needle: string) => `${SOURCE}:${lineOf(source, needle)}: DemoPlugin contributes`;
    expect(run.stderr).toContain(
      `${at('"PluginLibraryModule.skills": SKILLS')}["PluginLibraryModule.skills"]: 'SKILLS' is a reference`,
    );
    expect(run.stderr).toContain(
      `${at("setup },")}["PluginLibraryModule.mcpServers"][0].setup: 'setup' is shorthand for a reference`,
    );
    expect(run.stderr).toContain(
      `${at("...card")}["PluginLibraryModule.cards"][0]: '...card' is a spread`,
    );
    expect(run.stderr).toContain(
      `${at("[...WORKBENCHES]")}["PluginLibraryModule.workbenches"]: '...WORKBENCHES' is a spread`,
    );
    expect(fs.existsSync(path.join(dir, "ifaces.json"))).toBe(false);
  });

  it("refuses a decorator whose meta is held in a constant, whose contributions would otherwise vanish", () => {
    expect(run.stderr).toContain(
      `${SOURCE}:${lineOf(source, "@Component(META)")}: @Component(META) on OtherPlugin: the argument must be an object literal`,
    );
  });
});

describe("a package whose program reaches another package's sources", () => {
  let root: string;
  beforeAll(() => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "gen-ifaces-")));
    dirs.push(root);
    const files: Record<string, string> = {
      "host/package.json": JSON.stringify({ name: "@example/host", version: "1.0.0" }),
      "host/src/face.ts": `${HEADER}import { Interface } from "@prismshadow/penguin-core/plugin";
@Component({})
export class HostService {}

@Interface()
export abstract class HostClock {
  abstract now(): number;
}

export default { modules: [HostService] } satisfies Plugin;
`,
      "demo/package.json": JSON.stringify({ name: "@example/demo", version: "1.0.0" }),
      "demo/tsconfig.json": JSON.stringify({
        compilerOptions: { target: "es2022", module: "nodenext", noLib: true, types: [] },
        include: ["src"],
      }),
      "demo/src/index.ts": `${HEADER}import { Use } from "@prismshadow/penguin-core/plugin";
import { HostService, type HostClock } from "../../host/src/face.js";

@Component({})
export class DemoPlugin {
  host = HostService;
  @Use() clock!: HostClock;
}

export default { modules: [DemoPlugin] } satisfies Plugin;
`,
    };
    for (const [rel, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
      fs.writeFileSync(path.join(root, rel), text);
    }
  });

  const generate = (...extra: string[]): SpawnSyncReturns<string> =>
    spawnSync(
      process.execPath,
      [BIN, "--project", "tsconfig.json", ...extra, "--out", "ifaces.json"],
      { cwd: path.join(root, "demo"), encoding: "utf8" },
    );
  const table = () => JSON.parse(fs.readFileSync(path.join(root, "demo", "ifaces.json"), "utf8"));

  it(
    "with --sources src, keeps the other package's classes out and copies the interface it requires",
    () => {
      const run = generate("--sources", "src");
      expect(run.stderr).not.toMatch(/error/);
      expect(run.status).toBe(0);
      expect(Object.keys(table().modules)).toEqual(["DemoPlugin"]);
      expect(table().plugin).toEqual({ modules: ["DemoPlugin"], replaces: [] });
      expect(table().modules.DemoPlugin.requires.clock).toMatchObject({
        iface: "@example/host#HostClock",
      });
      expect(table().ifaces).toHaveProperty(["@example/host#HostClock"]);
    },
    SPAWN_BUDGET,
  );

  it(
    "without it, does not take the other package's default export for its plugin declaration",
    () => {
      const run = generate();
      expect(run.status).toBe(0);
      expect(table().plugin).toEqual({ modules: ["DemoPlugin"], replaces: [] });
    },
    SPAWN_BUDGET,
  );
});

describe("a signature over a template literal type", () => {
  // A `@Use`d host interface whose member takes a pattern type: `page-${string}` admits a
  // range of strings, and a definition is data — so it projects as `string` rather than
  // stopping the build. `SessionSource` is where the platform meets this today.
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "gen-ifaces-")));
  dirs.push(root);
  const files: Record<string, string> = {
    "host/package.json": JSON.stringify({ name: "@example/host", version: "1.0.0" }),
    "host/src/face.ts": `${HEADER}import { Interface } from "@prismshadow/penguin-core/plugin";
@Component({})
export class HostService {}

export type PageSource = \`page-\${string}\`;
export type Source = "user" | "workbench" | PageSource;

@Interface()
export abstract class HostIndex {
  abstract pageOf(sessionId: string): PageSource;
  abstract sourceOf(sessionId: string): Source;
}

export default { modules: [HostService] } satisfies Plugin;
`,
    "demo/package.json": JSON.stringify({ name: "@example/demo", version: "1.0.0" }),
    "demo/tsconfig.json": JSON.stringify({
      compilerOptions: { target: "es2022", module: "nodenext", noLib: true, types: [] },
      include: ["src"],
    }),
    "demo/src/index.ts": `${HEADER}import { Use } from "@prismshadow/penguin-core/plugin";
import { HostService, type HostIndex } from "../../host/src/face.js";

@Component({})
export class DemoPlugin {
  host = HostService;
  @Use() index!: HostIndex;
}

export default { modules: [DemoPlugin] } satisfies Plugin;
`,
  };
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }

  it(
    "projects the pattern as `string`, and the union it sits in likewise",
    () => {
      const run = spawnSync(
        process.execPath,
        [BIN, "--project", "tsconfig.json", "--sources", "src", "--out", "ifaces.json"],
        { cwd: path.join(root, "demo"), encoding: "utf8" },
      );
      expect(run.stderr).not.toMatch(/error/);
      expect(run.status).toBe(0);
      const table = JSON.parse(fs.readFileSync(path.join(root, "demo", "ifaces.json"), "utf8"));
      const iface = table.ifaces["@example/host#HostIndex"];
      // The pattern admits a range of strings, so the type it names is `string` — and being a
      // primitive it is written where it is used rather than emitted into `types` under a name.
      expect(iface.methods.pageOf.returns).toEqual({ data: "string" });
      expect(table.types).not.toHaveProperty(["@example/host#PageSource"]);
      // A union holding it keeps its literal members and widens only that one.
      const source = table.types["@example/host#Source"];
      expect(iface.methods.sourceOf.returns).toEqual({
        data: { $ref: "@example/host#Source" },
      });
      expect(source.split("|").sort()).toEqual(["'user'", "'workbench'", "string"]);
    },
    SPAWN_BUDGET,
  );
});

describe("a plugin with both main and browser entries in one tsconfig", () => {
  it("keeps one ifaces.json with both modules and separates browser metadata from plugin", () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "gen-ifaces-web-")));
    try {
      const coreDist = path.resolve(import.meta.dirname, "..");
      fs.writeFileSync(
        path.join(dir, "package.json"),
        JSON.stringify({
          name: "@test/dual-entry",
          version: "0.0.1",
          type: "module",
          main: "./dist/index.js",
          browser: "./src/web/index.ts",
          exports: {
            ".": { import: "./dist/index.js" },
          },
        }),
      );
      fs.writeFileSync(
        path.join(dir, "tsconfig.json"),
        JSON.stringify({
          compilerOptions: {
            target: "ES2022",
            module: "NodeNext",
            moduleResolution: "NodeNext",
            strict: true,
            noEmit: true,
            skipLibCheck: true,
            paths: {
              "@prismshadow/penguin-core/kernel": [
                path.join(coreDist, "dist", "kernel", "index.d.ts"),
              ],
            },
          },
          include: ["src"],
        }),
      );
      fs.mkdirSync(path.join(dir, "src", "web"), { recursive: true });
      fs.writeFileSync(
        path.join(dir, "src", "index.ts"),
        `import { Module } from "@prismshadow/penguin-core/kernel";
@Module()
export class DualServerModule {}
export default { modules: [DualServerModule] };
`,
      );
      fs.writeFileSync(
        path.join(dir, "src", "web", "index.ts"),
        `import { Module } from "@prismshadow/penguin-core/kernel";
@Module()
export class DualWebModule {}
export default { modules: [DualWebModule] };
`,
      );
      const res = spawnSync(
        process.execPath,
        [BIN, "--project", "tsconfig.json", "--out", "ifaces.json"],
        {
          cwd: dir,
          encoding: "utf8",
        },
      );
      expect(res.status, res.stderr).toBe(0);
      const table = JSON.parse(fs.readFileSync(path.join(dir, "ifaces.json"), "utf8")) as {
        modules: Record<string, unknown>;
        plugin: { modules: string[]; replaces: string[] };
        browser: { entry: string; modules: string[]; replaces: string[] };
      };
      expect(Object.keys(table.modules).sort()).toEqual(["DualServerModule", "DualWebModule"]);
      expect(table.plugin).toEqual({ modules: ["DualServerModule"], replaces: [] });
      expect(table.browser).toEqual({
        entry: "./src/web/index.ts",
        modules: ["DualWebModule"],
        replaces: [],
      });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("projection parity and CLI argument checks", () => {
  it(
    "inlines primitive boolean alias without colliding with same-named interface and preserves opaque fallback identity",
    () => {
      const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "gen-ifaces-parity-")));
      dirs.push(dir);
      fs.writeFileSync(
        path.join(dir, "package.json"),
        JSON.stringify({ name: "@example/parity", version: "1.0.0" }),
      );
      fs.writeFileSync(
        path.join(dir, "tsconfig.json"),
        JSON.stringify({
          compilerOptions: { target: "es2022", module: "nodenext", noLib: true, types: [] },
          include: ["src"],
        }),
      );
      fs.mkdirSync(path.join(dir, "src"), { recursive: true });
      fs.writeFileSync(
        path.join(dir, "src/index.ts"),
        `${HEADER}import { Interface } from "@prismshadow/penguin-core/plugin";

type Flag = true | false;
namespace DTO {
  export interface Flag {
    value: string;
  }
}

function unbox<T>(x: { [K in keyof T]: { value: T[K] } }): T {
  throw x;
}

@Interface()
export abstract class ParityIface {
  abstract use(bit: Flag, row: DTO.Flag): void;
}

@Component({})
export class ParityComp {
  api = unbox({ run: { value: (): number => 1 } });
}

export default { modules: [ParityComp] } satisfies Plugin;
`,
      );
      const run = spawnSync(
        process.execPath,
        [BIN, "--project", "tsconfig.json", "--out", "ifaces.json"],
        { cwd: dir, encoding: "utf8" },
      );
      expect(run.status, run.stderr).toBe(0);
      const out = JSON.parse(fs.readFileSync(path.join(dir, "ifaces.json"), "utf8"));
      expect(out.ifaces["@example/parity#ParityIface"].methods.use.params).toEqual([
        { data: "boolean" },
        { data: { $ref: "@example/parity#Flag" } },
      ]);
      expect(out.types["@example/parity#Flag"]).toEqual({ value: "string" });
      expect(out.ifaces["@example/parity#ParityComp"].fields.api).toEqual({
        opaque: "@example/parity#undefined",
      });

      const badFlag = spawnSync(
        process.execPath,
        [BIN, "--project", "tsconfig.json", "--out", "ifaces.json", "--check", "--components-out"],
        { cwd: dir, encoding: "utf8" },
      );
      expect(badFlag.status).toBe(2);
      expect(badFlag.stderr).toContain("--components-out");

      // Missing operand before --check must NOT swallow --check as a file path or overwrite stale output
      fs.writeFileSync(path.join(dir, "ifaces.json"), "stale\n");
      const swallowedCheck = spawnSync(
        process.execPath,
        [BIN, "--project", "tsconfig.json", "--out", "ifaces.json", "--components-out", "--check"],
        { cwd: dir, encoding: "utf8" },
      );
      expect(swallowedCheck.status).toBe(2);
      expect(swallowedCheck.stderr).toContain("missing value for --components-out");
      expect(fs.readFileSync(path.join(dir, "ifaces.json"), "utf8")).toBe("stale\n");
      expect(fs.existsSync(path.join(dir, "--check"))).toBe(false);
    },
    SPAWN_BUDGET,
  );
});
describe("external plugin declaration builds without workspace source", () => {
  const DIST_CLI = fileURLToPath(new URL("../dist/penguin-kit/cli.js", import.meta.url));
  const CORE_PKG_DIR = path.resolve(import.meta.dirname, "..");

  it(
    "resolves stamped published .d.ts declarations across renamed forwarding and rejects unmarked, concrete, forged, and missing-table inputs",
    () => {
      const storeDecl = {
        name: "Store",
        methods: {
          get: { params: [{ data: "string" }], returns: { data: { $ref: "@example/owner#Row" } } },
        },
        slots: {},
      };
      const hostTable = {
        ifaces: {
          "@example/owner#Store": storeDecl,
          "@example/host#Concrete": {
            name: "Concrete",
            methods: { run: { params: [], returns: { void: true } } },
            slots: {},
          },
        },
        types: { "@example/owner#Row": { id: "string" } },
        modules: {
          Concrete: {
            name: "Concrete",
            kind: "component",
            requires: {},
            provides: { Concrete: "@example/host#Concrete" },
            contributes: {},
            children: [],
          },
        },
      };
      const hostTableText = JSON.stringify(hostTable);
      const root = plugin({
        "tsconfig.json": JSON.stringify({
          compilerOptions: {
            target: "ES2022",
            module: "NodeNext",
            moduleResolution: "NodeNext",
            strict: true,
            noEmit: true,
            skipLibCheck: true,
          },
          include: ["src"],
        }),
        "node_modules/@example/host/package.json": JSON.stringify({
          name: "@example/host",
          type: "module",
          exports: {
            "./plugin": { types: "./dist/index.d.ts", import: "./dist/index.js" },
            "./ifaces.json": "./dist/ifaces.json",
          },
        }),
        "node_modules/@example/host/dist/index.d.ts": `/** @penguin @example/owner#Row */
export interface Row { id: string; }
/** @penguin @example/owner#Store */
export declare abstract class Store { abstract get(id: string): Row; }
/** @penguin @example/ghost#Forged */
export declare abstract class Forged { abstract ping(): void; }
export declare abstract class Unmarked { abstract ping(): void; }
export declare class Concrete { run(): void; }
`,
        "node_modules/@example/host/dist/ifaces.json": hostTableText,
        "src/forward.ts": `export type { Store } from "@example/host/plugin";
export type { Store as ForwardedStore } from "@example/host/plugin";
`,
        "src/index.ts": `import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import type { Row } from "@example/host/plugin";
import type { ForwardedStore as LocalStore } from "./forward.js";
@Component()
export class MyStore implements LocalStore {
  @Use() private readonly backing!: LocalStore;
  get(id: string): Row { return this.backing.get(id); }
}
export default { replaces: [MyStore] } satisfies Plugin;
`,
      });
      const coreLink = path.join(root, "node_modules/@prismshadow/penguin-core");
      fs.mkdirSync(coreLink, { recursive: true });
      fs.copyFileSync(path.join(CORE_PKG_DIR, "package.json"), path.join(coreLink, "package.json"));
      fs.symlinkSync(path.join(CORE_PKG_DIR, "dist"), path.join(coreLink, "dist"));

      const runCli = (out: string) =>
        spawnSync(
          process.execPath,
          [DIST_CLI, "build", "--project", "tsconfig.json", "--out", out],
          { cwd: root, encoding: "utf8" },
        );

      const ok = runCli("ifaces.json");
      expect(ok.status, ok.stderr).toBe(0);
      const emitted = JSON.parse(fs.readFileSync(path.join(root, "ifaces.json"), "utf8"));
      expect(emitted.aliases).toBeUndefined();
      expect(emitted.plugin).toEqual({ modules: [], replaces: ["MyStore"] });
      expect(emitted.modules.MyStore.requires.backing).toEqual({ iface: "@example/owner#Store" });
      expect(emitted.modules.MyStore.provides.Store).toBe("@example/owner#Store");
      expect(emitted.ifaces).toHaveProperty(["@example/owner#Store"]);
      expect(emitted.ifaces).not.toHaveProperty(["@example/host#Store"]);
      expect(emitted.ifaces).not.toHaveProperty(["@example/demo#Store"]);
      expect(emitted.ifaces).not.toHaveProperty(["@example/demo#ForwardedStore"]);
      expect(emitted.types["@example/owner#Row"]).toEqual({ id: "string" });
      expect(emitted.types).not.toHaveProperty(["@example/host#Row"]);
      expect(
        satisfies(
          emitted.ifaces["@example/demo#MyStore"],
          hostTable.ifaces["@example/owner#Store"],
          emitted,
        ),
      ).toEqual([]);

      const badFile = path.join(root, "src/bad.ts");
      fs.writeFileSync(
        badFile,
        `import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { Concrete, Forged, Unmarked } from "@example/host/plugin";
@Component()
export class Bad implements Concrete {
  @Use() private readonly u!: Unmarked;
  @Use() private readonly f!: Forged;
  run() {}
}
`,
      );
      const badClass = runCli("bad.json");
      expect(badClass.status).toBe(1);
      expect(badClass.stderr).toContain("implements 'Concrete', which is not an interface class");
      expect(badClass.stderr).toContain("got 'Unmarked'");
      expect(badClass.stderr).toContain("got 'Forged'");
      expect(fs.existsSync(path.join(root, "bad.json"))).toBe(false);
      fs.rmSync(badFile, { force: true });

      const pubHost = path.join(root, "node_modules/@example/host");
      const pubIfaces = path.join(pubHost, "dist/ifaces.json");
      fs.rmSync(pubIfaces, { force: true });
      fs.mkdirSync(path.join(pubHost, "src"), { recursive: true });
      fs.writeFileSync(path.join(pubHost, "src/ifaces.json"), hostTableText);
      const missingRun = runCli("missing.json");
      expect(missingRun.status).toBe(1);
      expect(missingRun.stderr).toContain("not an interface class");
      expect(fs.existsSync(path.join(root, "missing.json"))).toBe(false);
    },
    SPAWN_BUDGET * 2,
  );

  it(
    "demangles namespace display names and rejects cross-library data collisions and manual pins",
    () => {
      expect(
        describeProblem({
          path: "/App/Demo",
          kind: "unknown-iface",
          alias: "machines",
          ref: "penguin.server#ProjectMachines",
        }),
      ).toContain("'penguin::server::ProjectMachines'");
      expect(show({ iface: "penguin#Db" })).toBe("penguin::Db");
      expect(show({ iface: "penguin.xyz#Repo" })).toBe("penguin.xyz::Repo");
      expect(show({ iface: "@acme/git#Repo" })).toBe("@acme/git::Repo");

      const collideDir = plugin({
        "tsconfig.json": JSON.stringify({
          compilerOptions: { target: "es2022", module: "nodenext", noLib: true, types: [] },
          include: ["library/a/src", "library/b/src"],
        }),
        "library/a/package.json": JSON.stringify({ name: "@prismshadow/penguin-library-a" }),
        "library/a/src/index.ts": `declare function Interface(): any;
export interface Shared { id: string; }
@Interface()
export abstract class A { abstract get(): Shared; }
`,
        "library/b/package.json": JSON.stringify({ name: "@prismshadow/penguin-library-b" }),
        "library/b/src/index.ts": `declare function Interface(): any;
export interface Shared { id: string; }
@Interface()
export abstract class B { abstract get(): Shared; }
`,
      });
      const collided = build(collideDir);
      expect(collided.status).toBe(1);
      expect(collided.stderr).toContain("data type key 'penguin#Shared' is already claimed");

      const pinDir = plugin({
        "src/index.ts": `declare function Interface(key?: string): any;
@Interface("penguin#Forged")
export abstract class Forged { abstract ping(): void; }
`,
      });
      const pinned = build(pinDir);
      expect(pinned.status).toBe(1);
      expect(pinned.stderr).toContain("per-interface namespace/key annotations are not allowed");
    },
    SPAWN_BUDGET * 2,
  );
});

it(
  "builds the declared Workbench module graph and checks it without writing",
  () => {
    const dir = plugin({
      [SOURCE]: `${HEADER}
@Component({ contributes: {
  "PluginLibraryModule.workbenches": [{ id: "demo.board", name: "board", path: "apps/board" }],
} })
export class BoardPlugin {}
export default { modules: [BoardPlugin] } satisfies Plugin;`,
      "apps/board/package.json": JSON.stringify({ type: "module", main: "./dist/index.js" }),
      "apps/board/index.ts": 'export { default } from "./handler.js";',
      "apps/board/handler.ts": 'export { default } from "./value.js";',
      "apps/board/value.js": "export default 42;",
    });
    const shared = plugin({ "src/shared.ts": "export {};" });
    const result = spawnSync(
      process.execPath,
      [BIN, "-p", path.join(shared, "tsconfig.json"), "-p", "tsconfig.json"],
      { cwd: dir, encoding: "utf8" },
    );
    expect(result.status, result.stderr).toBe(0);
    const output = path.join(dir, "apps/board/dist/handler.js");
    const before = fs.readFileSync(output, "utf8");
    fs.writeFileSync(path.join(dir, "apps/board/handler.ts"), "export default 43;");
    const check = spawnSync(process.execPath, [BIN, "--check"], { cwd: dir, encoding: "utf8" });
    expect(check.status).toBe(1);
    expect(check.stderr).toContain("handler.js is stale");
    expect(fs.readFileSync(output, "utf8")).toBe(before);
    expect(createRequire(path.join(dir, "package.json"))("./apps/board").default).toBe(42);
  },
  SPAWN_BUDGET,
);

describe("explicit @Component name warning", () => {
  it(
    "warns only when an explicit @Component name repeats its class name",
    () => {
      const dir = plugin({
        [SOURCE]: `import { Component } from "@prismshadow/penguin-core/kernel";
@Component({ name: "PasswordFactor", contributes: { "Host.factors": [{ id: "password.factor" }] } })
export class PasswordFactor {}
@Component({ name: "AuthenticatorImpl" })
export class AuthenticatorService {}
@Component()
export class PlainComponent {}
`,
      });
      const res = build(dir);
      expect(res.status, res.stderr).toBe(0);
      expect(res.stderr.trim()).toBe(
        `gen-ifaces: warning: ${SOURCE}:2: @Component 'PasswordFactor' repeats its class name in 'name'; omit only 'name'`,
      );
      const { modules } = JSON.parse(fs.readFileSync(path.join(dir, "ifaces.json"), "utf8"));
      expect(Object.keys(modules).sort()).toEqual([
        "AuthenticatorImpl",
        "PasswordFactor",
        "PlainComponent",
      ]);
      expect(modules.PasswordFactor.contributes).toEqual({
        "Host.factors": [{ id: "password.factor" }],
      });
      expect(modules.AuthenticatorImpl.provides).toEqual({
        AuthenticatorService: "@example/demo#AuthenticatorService",
      });
    },
    SPAWN_BUDGET,
  );
});
