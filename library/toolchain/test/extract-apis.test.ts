import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterAll, describe, expect, it } from "vitest";
import { parseWorkbenchPackageJson, pluginSlugOf } from "../src/docs-schema.js";
import {
  extractClassHttpEndpoints,
  extractCommanderInfo,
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

describe("toolchain AST extractors", () => {
  it("extracts HTTP endpoints across verbs, .on(), and const paths while ignoring .use()", () => {
    const { root, program, checker } = createProgramFromFiles({
      "routes.ts": `
        const PAIR_PATH = "/extension/pair";
        const METHODS = ["GET", "POST"] as const;
        export function createRoutes(app: any) {
          app.use("*", mw);
          app.get("/health", ok);
          app.post(PAIR_PATH, pair);
          app.post(PAIR_PATH, pairDup);
          app.on(METHODS, "/bridge", handleBridge);
          app.on("DELETE", "/items/:id", remove);
          app.get("relative-ignored", noop);
        }
      `,
    });
    const sf = program.getSourceFile(path.join(root, "routes.ts"))!;
    const eps = extractEndpoints(ts, sf, sf, checker);

    expect(eps.map((e) => `${e.method} ${e.path}`)).toEqual([
      "GET /health",
      "POST /extension/pair",
      "GET /bridge",
      "POST /bridge",
      "DELETE /items/:id",
    ]);
  });

  it("attributes HTTP endpoints via both @Bind field initializers and this.<field> assignments", () => {
    const { root, program, checker } = createProgramFromFiles({
      "public-routes.ts": `
        export function buildPublic(app: any) {
          app.post("/pair", () => {});
        }
      `,
      "admin-routes.ts": `
        export function buildAdmin(app: any) {
          app.get("/sessions", () => {});
        }
      `,
      "mod.ts": `
        import { buildPublic } from "./public-routes.js";
        import { buildAdmin } from "./admin-routes.js";
        export class DemoHttp {
          pub = buildPublic;
          adm: unknown;
          setup() {
            this.adm = buildAdmin();
          }
        }
      `,
    });
    const sf = program.getSourceFile(path.join(root, "mod.ts"))!;
    const clsDecl = sf.statements.find(ts.isClassDeclaration)!;

    const eps = extractClassHttpEndpoints(
      ts,
      clsDecl,
      sf,
      root,
      [
        { field: "pub", id: "pub", type: "unknown" },
        { field: "adm", id: "adm", type: "unknown" },
      ],
      [
        { id: "pub", prefix: "/api/demo/public", auth: "none", order: 1, origin: "—" },
        { id: "adm", prefix: "/api/demo", auth: "admin", order: 2, origin: "—" },
      ],
      true,
      checker,
    );

    expect(eps).toEqual([
      expect.objectContaining({
        method: "POST",
        path: "/pair",
        mountPrefix: "/api/demo/public",
        auth: "none",
        file: "public-routes.ts",
      }),
      expect.objectContaining({
        method: "GET",
        path: "/sessions",
        mountPrefix: "/api/demo",
        auth: "admin",
        file: "admin-routes.ts",
      }),
    ]);
  });

  it("extracts chained CLI subcommands and options in source order without duplicating prefix", () => {
    const { root, program, checker } = createProgramFromFiles({
      "cli.ts": `
        function addFlags(cmd: any) {
          cmd
            .option("--out <dir>", "Output directory")
            .requiredOption("--target <name>", "Target name");
        }
        export function register(program: any) {
          const sub = program.command("demo sync");
          addFlags(sub);
          program.command("status").option("--json", "Emit JSON");
        }
      `,
    });
    const sf = program.getSourceFile(path.join(root, "cli.ts"))!;
    const fn = sf.statements.find(
      (s): s is ts.FunctionDeclaration =>
        ts.isFunctionDeclaration(s) && s.name?.text === "register",
    )!;
    const details = extractCommanderInfo(ts, fn, checker, ["demo"]);

    expect(details.commands).toEqual(["demo sync", "demo status"]);
    expect(details.options).toEqual([
      { flag: "--out <dir>", desc: "Output directory", required: false, command: "demo sync" },
      { flag: "--target <name>", desc: "Target name", required: true, command: "demo sync" },
      { flag: "--json", desc: "Emit JSON", required: false, command: "demo status" },
    ]);
  });

  it("produces collision-free Windows-safe plugin slugs and normalizes workbench manifests", () => {
    const a = pluginSlugOf("@penguinharness/index.md");
    const b = pluginSlugOf("@penguinharness/index-md");
    expect(a).not.toBe(b);
    expect(a).not.toContain(".");

    const parsed = parseWorkbenchPackageJson(
      {
        version: "2026.12.06.1",
        penguin: {
          appCenter: { title: "Demo WB", show: true, tab: "main" },
          modules: [
            {
              name: "DemoWbModule",
              contributes: {
                "WebModule.sessionTabs": [
                  {
                    id: "main-tab",
                    key: "main",
                    title: "Main Tab",
                    renderer: { iframe: { src: "./index.html" } },
                  },
                ],
              },
            },
          ],
        },
      },
      "fallback-wb",
    );
    expect(parsed).toEqual({
      title: "Demo WB",
      version: "2026.12.06.1",
      appCenter: true,
      tabs: [
        {
          id: "main-tab",
          key: "main",
          title: "Main Tab",
          renderer: "iframe: ./index.html",
        },
      ],
      modules: [
        {
          name: "DemoWbModule",
          requires: [],
          provides: [],
          contributes: ["WebModule.sessionTabs"],
        },
      ],
    });
  });

  it("fails cleanly with UsageError when tsconfig is missing", () => {
    const missing = path.join(os.tmpdir(), "nonexistent-penguin-tsconfig-99999.json");
    expect(() =>
      runGenDocs({
        projects: [missing],
        outDir: path.join(os.tmpdir(), "out"),
        sourceRoots: [],
        checkOnly: false,
      }),
    ).toThrow(UsageError);
  });
});
