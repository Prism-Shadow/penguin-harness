import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterAll, describe, expect, it } from "vitest";
import { rewriteLocalGuideLinks } from "../references/src/build-markdown.js";
import { extractCliCommands } from "../references/src/extract/cli.js";
import { extractHttpContribs } from "../references/src/extract/http.js";
import { EMPTY_DOC } from "../references/src/jsdoc.js";
import type { ModuleRecord } from "../references/src/types.js";

const tmpDirs: string[] = [];
afterAll(() => {
  for (const dir of tmpDirs) fs.rmSync(dir, { recursive: true, force: true });
});

function createFixtureProgram(files: Record<string, string>) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "docs-refs-")));
  tmpDirs.push(root);
  const absFiles: string[] = [];
  for (const [rel, code] of Object.entries(files)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, code, "utf8");
    absFiles.push(full);
  }
  const program = ts.createProgram(absFiles, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    noLib: true,
    types: [],
  });
  return { root, program, checker: program.getTypeChecker() };
}

function makeModuleNode(
  overrides: Pick<ModuleRecord, "name" | "slug" | "file" | "line" | "binds" | "contributes">,
): ModuleRecord {
  return {
    kind: "module",
    pkg: "@example/demo",
    pkgSub: "",
    area: "plugin",
    doc: EMPTY_DOC,
    children: [],
    exports: [],
    context: null,
    uses: [],
    provides: [],
    implements: [],
    methods: [],
    rawDecl: "",
    parents: [],
    resolvedChildren: [],
    ...overrides,
  };
}

describe("references extractors and Markdown link rewriter", () => {
  it("extracts initializer and setup() HTTP routes through shared extractClassHttpEndpoints", () => {
    const { root, program, checker } = createFixtureProgram({
      "mod.ts": `
        export class DemoHttp {
          routes = new Hono().get("/a", () => {});
          setup() { this.routes.post("/b", () => {}); }
        }
      `,
    });
    const sf = program.getSourceFile(path.join(root, "mod.ts"))!;
    const cls = sf.statements.find(ts.isClassDeclaration)!;
    const node = makeModuleNode({
      name: "DemoHttp",
      slug: "demo-http",
      file: "mod.ts",
      line: 2,
      binds: [{ field: "routes", id: "r", type: "any", typeRefs: [], raw: "" }],
      contributes: { "HttpModule.routes": [{ id: "r", prefix: "/api/demo", auth: "user" }] },
    });
    const result = extractHttpContribs({
      repo: root,
      allNodes: [node],
      fileSfCache: new Map([["mod.ts", sf]]),
      classNodeByKey: new Map([["mod.ts#DemoHttp", cls]]),
      checker,
      nodeHref: () => "/ref/mod",
    });
    expect(result[0]!.endpoints.map((e) => `${e.method} ${e.path}`)).toEqual(["GET /a", "POST /b"]);
  });

  it("does not leak flags via file-wide fallback when a sole CLI command registers no flags", () => {
    const { root, program, checker } = createFixtureProgram({
      "cli.ts": `
        function unusedHelper(cmd: any) { cmd.option("--leak", "Should not leak"); }
        export class PlainCli {
          cmd = { register(_cmd: any) {} };
        }
      `,
    });
    const sf = program.getSourceFile(path.join(root, "cli.ts"))!;
    const cls = sf.statements.find(ts.isClassDeclaration)!;
    const node = makeModuleNode({
      name: "PlainCli",
      slug: "plain-cli",
      file: "cli.ts",
      line: 3,
      binds: [{ field: "cmd", id: "plain", type: "any", typeRefs: [], raw: "" }],
      contributes: { "PluginCliCommandsProvider.commands": [{ id: "plain", key: "plain" }] },
    });
    const cmds = extractCliCommands({
      repo: root,
      allNodes: [node],
      fileSfCache: new Map([["cli.ts", sf]]),
      classNodeByKey: new Map([["cli.ts#PlainCli", cls]]),
      checker,
      nodeHref: () => "/ref/cli",
    });
    expect(cmds[0]!.options).toEqual([]);
  });

  it("rewrites only the link destination when label contains inline code with `](`", () => {
    expect(rewriteLocalGuideLinks('Check [See `x](/quickstart)`](/quickstart#install "Q").')).toBe(
      'Check [See `x](/quickstart)`](./quickstart.md#install "Q").',
    );
  });
});
