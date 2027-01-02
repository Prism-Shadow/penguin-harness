/**
 * `pek test` command planning tests.
 *
 * - Given `pek test` run bare inside `library/trace`, it fails with UsageError.
 * - Given `pek test` run inside `packages/server` with `--shard=1/3`, it skips `gen:ifaces`
 *   when `src/ifaces.json` exists and forwards `--shard=1/3` to Vitest.
 * - Given `pek test` run inside `packages/web`, it generates `test/ifaces.json` and runs Vitest.
 * - Given `pek test library/trace` from the repo root, it plans library Node, server-related,
 *   and web-related Vitest slices for `@prismshadow/penguin-library-trace`.
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { UsageError } from "../src/kit-context.js";
import { planTestRun } from "../src/test-cmd/index.js";

const roots: string[] = [];

function makeFixtureRepo(): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "pek-test-cmd-"));
  roots.push(root);
  writeFileSync(
    path.join(root, "pnpm-workspace.yaml"),
    "packages:\n  - library/*\n  - packages/*\n",
  );

  const put = (rel: string, content: string): void => {
    const full = path.join(root, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content);
  };

  put("library/trace/package.json", JSON.stringify({ name: "@prismshadow/penguin-library-trace" }));
  put("library/trace/test/trace.test.ts", "export {};\n");
  put("library/trace/src/web/test/panel.test.ts", "export {};\n");

  put("packages/server/package.json", JSON.stringify({ name: "@prismshadow/penguin-server" }));
  put("packages/server/src/ifaces.json", "{}");
  put(
    "packages/server/test/traces.test.ts",
    'import "@prismshadow/penguin-library-trace/types";\n',
  );
  put("packages/server/test/unrelated.test.ts", "export {};\n");

  put("packages/web/package.json", JSON.stringify({ name: "@prismshadow/penguin-web" }));
  put("packages/web/src/ifaces.json", "{}");
  put("packages/web/src/plugin-web.gen.ts", "export {};\n");
  put("packages/web/test/ifaces.json", "{}");
  put("packages/web/test/trace-nav.test.ts", 'import "@prismshadow/penguin-library-trace/web";\n');
  put("packages/web/test/other.test.ts", "export {};\n");

  return root;
}

afterEach(() => {
  while (roots.length > 0) {
    rmSync(roots.pop()!, { recursive: true, force: true });
  }
});

describe("pek test planner", () => {
  it("rejects bare pek test inside a library package", () => {
    const root = makeFixtureRepo();
    expect(() => planTestRun([], path.join(root, "library/trace"))).toThrow(UsageError);
  });

  it("plans server host run and skips gen:ifaces when --shard is passed and table exists", () => {
    const root = makeFixtureRepo();
    const steps = planTestRun(["--shard=1/3", "--coverage"], path.join(root, "packages/server"));
    expect(steps).toEqual([
      {
        label: "server:vitest",
        cwd: path.join(root, "packages/server"),
        command: "pnpm",
        args: ["exec", "vitest", "run", "--passWithNoTests", "--shard=1/3", "--coverage"],
      },
    ]);
  });

  it("plans web host gen:ifaces and vitest run", () => {
    const root = makeFixtureRepo();
    const steps = planTestRun([], path.join(root, "packages/web"));
    expect(steps.map((s) => s.label)).toEqual(["web:gen:ifaces", "web:vitest"]);
  });

  it("resolves pek test library/trace across library, server-related, and web-related slices", () => {
    const root = makeFixtureRepo();
    const steps = planTestRun(["library/trace", "--maxWorkers=1"], root);
    expect(steps.map((s) => s.label)).toEqual([
      "library/trace:vitest",
      "server:gen:ifaces",
      "server:related",
      "web:gen:ifaces",
      "web:related",
    ]);
    expect(steps[2]!.args).toContain("test/traces.test.ts");
    expect(steps[2]!.args).not.toContain("test/unrelated.test.ts");
    expect(steps[4]!.args).toContain("test/trace-nav.test.ts");
    expect(steps[4]!.args).toContain("../../library/trace/src/web/test/panel.test.ts");
    expect(steps[4]!.args).not.toContain("test/other.test.ts");
  });

  it("resolves bare library/<name> from repo root even inside packages/server and plans all slices", () => {
    const root = makeFixtureRepo();
    const steps = planTestRun(["library/trace"], path.join(root, "packages/server"));
    expect(steps.map((s) => s.label)).toEqual([
      "library/trace:vitest",
      "server:gen:ifaces",
      "server:related",
      "web:gen:ifaces",
      "web:related",
    ]);
  });

  it("reruns web:gen:ifaces under --shard when src/ifaces.json is missing", () => {
    const root = makeFixtureRepo();
    rmSync(path.join(root, "packages/web/src/ifaces.json"));
    const steps = planTestRun(["--shard=1/2"], path.join(root, "packages/web"));
    expect(steps.map((s) => s.label)).toEqual(["web:gen:ifaces", "web:vitest"]);
  });
});
