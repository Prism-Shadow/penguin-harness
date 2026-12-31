import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const BIN = fileURLToPath(new URL("../bin/penguin-kit.mjs", import.meta.url));
const DIST_CLI = fileURLToPath(new URL("../dist/penguin-kit/cli.js", import.meta.url));
const SPAWN_BUDGET = 30_000;

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

function makePlugin(): string {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "penguin-kit-")));
  dirs.push(dir);
  fs.mkdirSync(path.join(dir, "src"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify({
      name: "@example/kit-demo",
      version: "1.0.0",
      description: "Demo plugin for penguin-kit CLI tests.",
      type: "module",
    }),
  );
  fs.writeFileSync(
    path.join(dir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: { target: "es2022", module: "nodenext", noLib: true, types: [] },
      include: ["src"],
    }),
  );
  fs.writeFileSync(
    path.join(dir, "src", "index.ts"),
    `declare function Module(meta?: unknown): any;
/** Demo module for penguin-kit build & docs. */
@Module({})
export class DemoModule {}
export default { modules: [DemoModule] };
`,
  );
  return dir;
}

describe("penguin-kit CLI (alias: pek)", () => {
  it(
    "runs `penguin-kit build` and `penguin-kit docs` with default flags",
    () => {
      const dir = makePlugin();
      const buildRes = spawnSync(process.execPath, [BIN, "build"], {
        cwd: dir,
        encoding: "utf8",
      });
      expect(buildRes.status, buildRes.stderr).toBe(0);
      expect(fs.existsSync(path.join(dir, "ifaces.json"))).toBe(true);

      const docsRes = spawnSync(process.execPath, [BIN, "docs"], {
        cwd: dir,
        encoding: "utf8",
      });
      expect(docsRes.status, docsRes.stderr).toBe(0);
      expect(fs.existsSync(path.join(dir, "docs", "plugin-index.json"))).toBe(true);
      expect(fs.readFileSync(path.join(dir, "docs", "index.md"), "utf8")).toContain("DemoModule");

      // Hand-written files in docs/ must be preserved across regenerations
      const customNote = path.join(dir, "docs", "ARCHITECTURE.md");
      fs.writeFileSync(customNote, "# Custom Note\n");
      const docsRes2 = spawnSync(process.execPath, [BIN, "docs"], {
        cwd: dir,
        encoding: "utf8",
      });
      expect(docsRes2.status, docsRes2.stderr).toBe(0);
      expect(fs.existsSync(customNote)).toBe(true);

      // Refuses --out . (package root) and missing option operands
      expect(
        spawnSync(process.execPath, [BIN, "docs", "--out", "."], { cwd: dir, encoding: "utf8" })
          .status,
      ).toBe(2);
      expect(
        spawnSync(process.execPath, [BIN, "docs", "--out", "--check"], {
          cwd: dir,
          encoding: "utf8",
        }).status,
      ).toBe(2);
    },
    SPAWN_BUDGET,
  );

  it(
    "rejects unknown subcommands with exit code 2 and suggests close matches",
    () => {
      const res = spawnSync(process.execPath, [BIN, "nope"], { encoding: "utf8" });
      expect(res.status).toBe(2);
      expect(res.stderr).toContain("unknown command 'nope'");

      const typo = spawnSync(process.execPath, [BIN, "bld"], { encoding: "utf8" });
      expect(typo.status).toBe(2);
      expect(typo.stderr).toContain("Did you mean build?");

      // Verify the published ESM bundle exists and executes without CJS require failures.
      expect(
        fs.existsSync(DIST_CLI),
        "dist/penguin-kit/cli.js missing; core build must emit the standalone CLI bundle",
      ).toBe(true);
      const bundled = spawnSync(process.execPath, [DIST_CLI, "--help"], { encoding: "utf8" });
      expect(bundled.status, bundled.stderr).toBe(0);
      expect(bundled.stdout).toContain("penguin-kit");
    },
    SPAWN_BUDGET,
  );
});
