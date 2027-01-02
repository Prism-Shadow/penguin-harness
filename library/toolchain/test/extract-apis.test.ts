import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterAll, describe, expect, it } from "vitest";
import { parseWorkbenchPackageJson, pluginSlugOf, slugOf } from "../src/docs-schema.js";
import {
  extractClassCliInfo,
  extractClassHttpEndpoints,
  extractEndpoints,
} from "../src/gen-docs/extract-apis.js";
import { runGenDocs } from "../src/gen-docs/index.js";
import { UsageError } from "../src/kit-context.js";

const tmpDirs: string[] = [];
afterAll(() => {
  for (const dir of tmpDirs) fs.rmSync(dir, { recursive: true, force: true });
});

function createProgramFromFiles(files: Record<string, string>) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "toolchain-ast-")));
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

describe("toolchain AST extractors and docs schema", () => {
  it("extracts Hono routes across verbs, .on() spreads, const paths, and multi-mount @Bind classes", () => {
    const { root, program, checker } = createProgramFromFiles({
      "admin-routes.ts": `
        const READ = ["GET", "POST"] as const;
        const BRIDGE = "/bridge";
        let dyn = "/ignored";
        export function buildAdmin(app: any) {
          app.use("*", mw);
          app.get("/sessions", ok);
          app.get(dyn, noop);
          app.on([...READ, "HEAD"], BRIDGE, handleBridge);
        }
      `,
      "mod.ts": `
        import { buildAdmin } from "./admin-routes.js";
        export class DemoHttp {
          pub = new Hono().post("/pair", () => {});
          adm: unknown;
          setup() { this.adm = buildAdmin(); }
        }
      `,
    });
    const adminSf = program.getSourceFile(path.join(root, "admin-routes.ts"))!;
    expect(
      extractEndpoints(ts, adminSf, adminSf, checker).map((e) => `${e.method} ${e.path}`),
    ).toEqual(["GET /sessions", "GET /bridge", "POST /bridge", "HEAD /bridge"]);

    const sf = program.getSourceFile(path.join(root, "mod.ts"))!;
    const cls = sf.statements.find(ts.isClassDeclaration)!;
    const eps = extractClassHttpEndpoints(
      ts,
      cls,
      sf,
      root,
      [
        { field: "pub", id: "pub" },
        { field: "adm", id: "adm" },
      ],
      [
        { id: "pub", prefix: "/api/demo/public", auth: "none" },
        { id: "adm", prefix: "/api/demo", auth: "admin" },
      ],
      true,
      checker,
    );
    expect(eps.map((e) => `${e.mountPrefix} ${e.method} ${e.path}`)).toEqual([
      "/api/demo/public POST /pair",
      "/api/demo GET /sessions",
      "/api/demo GET /bridge",
      "/api/demo POST /bridge",
      "/api/demo HEAD /bridge",
    ]);
  });

  it("isolates sibling CLI commands and skips dynamic switch branches instead of fabricating flags", () => {
    const { root, program, checker } = createProgramFromFiles({
      "cli.ts": `
        function declareOp(node: any, op: string) {
          switch (op) {
            case "i2t":
              node.requiredOption("--image <file>", "Image");
              break;
          }
          return node.option("--json", "JSON").option("--detach", "Detach");
        }
        export function operationCommand(op: string) {
          return { register(command: any) { declareOp(command, op); } };
        }
        function addFlags(sub: any) {
          sub.option("--child-only", "Child flag");
        }
        export class MixedCommands {
          t2t = (operationCommand("t2t"));
          inline = {
            register: (cmd: any) => {
              addFlags(cmd.command("prune").option("--dry-run", "Dry run"));
            },
          };
        }
      `,
    });
    const sf = program.getSourceFile(path.join(root, "cli.ts"))!;
    const cls = sf.statements.find(ts.isClassDeclaration)!;
    const binds = [
      { field: "t2t", id: "tools.t2t" },
      { field: "inline", id: "tools.inline" },
    ];

    const t2t = extractClassCliInfo(
      ts,
      cls,
      sf,
      binds,
      "tools.t2t",
      ["tools", "t2t"],
      false,
      checker,
    );
    expect(t2t.commands).toEqual([]);
    expect(t2t.options.map((o) => o.flag)).toEqual(["--json", "--detach"]);

    const inline = extractClassCliInfo(
      ts,
      cls,
      sf,
      binds,
      "tools.inline",
      ["tools", "inline"],
      false,
      checker,
    );
    expect(inline.commands).toEqual(["tools inline prune"]);
    expect(inline.options.map((o) => `${o.command}:${o.flag}`)).toEqual([
      "tools inline prune:--child-only",
      "tools inline prune:--dry-run",
    ]);
  });

  it("slugifies acronyms/plugins safely, normalizes workbench manifests, and rejects missing tsconfig", () => {
    expect(slugOf("QQTransportHandle")).toBe("qq-transport-handle");
    expect(pluginSlugOf("@penguinharness/index.md")).not.toBe(
      pluginSlugOf("@penguinharness/index-md"),
    );

    const wb = parseWorkbenchPackageJson(
      {
        version: "1.0.0",
        penguin: {
          appCenter: { title: "Demo WB", show: true },
          modules: [
            {
              name: "DemoWb",
              contributes: {
                "WebModule.sessionTabs": [
                  {
                    id: "t",
                    key: "main",
                    title: "Main",
                    renderer: { iframe: { src: "./i.html" } },
                  },
                ],
              },
            },
          ],
        },
      },
      "fallback",
    );
    expect(wb.tabs).toEqual([
      { id: "t", key: "main", title: "Main", renderer: "iframe: ./i.html" },
    ]);

    expect(() =>
      runGenDocs({
        projects: [path.join(os.tmpdir(), "nonexistent-penguin-tsconfig-99999.json")],
        outDir: path.join(os.tmpdir(), "out"),
        sourceRoots: [],
        checkOnly: false,
      }),
    ).toThrow(UsageError);
  });
});
