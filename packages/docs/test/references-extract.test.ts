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

describe("references HTTP/CLI extractors and Markdown link rewriter", () => {
  it("extracts inline multi-mount HTTP routes alongside factory routes", () => {
    const { root, program, checker } = createFixtureProgram({
      "admin.ts": `
        export function buildAdmin(app: any) {
          app.get("/sessions", () => {});
        }
      `,
      "mod.ts": `
        import { buildAdmin } from "./admin.js";
        export class DemoHttp {
          pub = new Hono().post("/pair", () => {});
          adm: any;
          setup() {
            this.adm = buildAdmin();
          }
        }
      `,
    });
    const sf = program.getSourceFile(path.join(root, "mod.ts"))!;
    const cls = sf.statements.find(ts.isClassDeclaration)!;
    const node = makeModuleNode({
      name: "DemoHttp",
      slug: "demo-http",
      file: "mod.ts",
      line: 3,
      binds: [
        { field: "pub", id: "pub", type: "any", typeRefs: [], raw: "" },
        { field: "adm", id: "adm", type: "any", typeRefs: [], raw: "" },
      ],
      contributes: {
        "HttpModule.routes": [
          { id: "pub", prefix: "/api/demo/public", auth: "none", order: 1 },
          { id: "adm", prefix: "/api/demo", auth: "admin", order: 2 },
        ],
      },
    });

    const result = extractHttpContribs({
      repo: root,
      allNodes: [node],
      fileSfCache: new Map([["mod.ts", sf]]),
      classNodeByKey: new Map([["mod.ts#DemoHttp", cls]]),
      checker,
      nodeHref: () => "/ref/mod",
    });

    expect(result).toHaveLength(1);
    expect(result[0]!.endpoints).toEqual([
      expect.objectContaining({
        method: "POST",
        path: "/pair",
        mountPrefix: "/api/demo/public",
        auth: "none",
        entryId: "pub",
      }),
      expect.objectContaining({
        method: "GET",
        path: "/sessions",
        mountPrefix: "/api/demo",
        auth: "admin",
        entryId: "adm",
        file: "admin.ts",
      }),
    ]);
  });

  it("isolates sibling CLI commands and narrows switch branches in references extraction", () => {
    const { root, program, checker } = createFixtureProgram({
      "cli.ts": `
        function declareOp(node: any, op: string) {
          switch (op) {
            case "t2t":
              node.argument("<text...>", "Text");
              break;
            case "i2t":
              node.requiredOption("--image <file>", "Image");
              break;
          }
          return node.option("--json", "JSON");
        }
        function opCmd(op: string) {
          return {
            register(command: any) {
              declareOp(command, op);
            },
          };
        }
        export class MultiCli {
          t2t = opCmd("t2t");
          i2t = opCmd("i2t");
          inline = {
            register(cmd: any) {
              cmd.option("--inline-only", "Inline");
            },
          };
        }
      `,
    });
    const sf = program.getSourceFile(path.join(root, "cli.ts"))!;
    const cls = sf.statements.find(ts.isClassDeclaration)!;
    const node = makeModuleNode({
      name: "MultiCli",
      slug: "multi-cli",
      file: "cli.ts",
      line: 19,
      binds: [
        { field: "t2t", id: "tools.t2t", type: "any", typeRefs: [], raw: "" },
        { field: "i2t", id: "tools.i2t", type: "any", typeRefs: [], raw: "" },
        { field: "inline", id: "tools.inline", type: "any", typeRefs: [], raw: "" },
      ],
      contributes: {
        "PluginCliCommandsProvider.commands": [
          { id: "tools.t2t", key: "tools.t2t" },
          { id: "tools.i2t", key: "tools.i2t" },
          { id: "tools.inline", key: "tools.inline" },
        ],
      },
    });

    const cmds = extractCliCommands({
      repo: root,
      allNodes: [node],
      fileSfCache: new Map([["cli.ts", sf]]),
      classNodeByKey: new Map([["cli.ts#MultiCli", cls]]),
      checker,
      nodeHref: () => "/ref/cli",
    });

    const byName = new Map(cmds.map((c) => [c.name, c.options.map((o) => o.flag)]));
    expect(byName.get("tools.t2t")).toEqual(["--json"]);
    expect(byName.get("tools.i2t")).toEqual(["--image <file>", "--json"]);
    expect(byName.get("tools.inline")).toEqual(["--inline-only"]);
  });

  it("rewrites only the Markdown link destination even when link label contains `](` inside inline code", () => {
    const input = 'Check [See `x](/quickstart)`](/quickstart#install "Quickstart") now.';
    const output = rewriteLocalGuideLinks(input);
    expect(output).toBe('Check [See `x](/quickstart)`](./quickstart.md#install "Quickstart") now.');
  });
});
