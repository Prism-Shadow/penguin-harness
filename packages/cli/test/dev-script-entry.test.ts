/**
 * Drift guard for the source entry and watcher/prebuild commands the dev runners execute.
 *
 * Only `src/penguin.ts` runs the CLI: it calls `cli()` and sets the exit code, and tsup
 * builds it into the `penguin` bin. `src/index.ts` merely exports `cli()`, so a runner
 * pointed at it imports the module, executes nothing and exits 0 — indistinguishable, at
 * the terminal, from a CLI that started and printed nothing. Splitting the entry in #298
 * updated this package's own `penguin` script and left the repo root's behind, which is
 * exactly that silent no-op. If this test fails, point the failing script at the source
 * file matching the bin.
 *
 * - Given the CLI bin entry in `packages/cli/package.json`, when resolving the dev runner's
 *   source file, then both the root and `packages/cli` `penguin` scripts pass `src/penguin.ts`
 *   to `tsx`.
 * - Given `dev-server.mjs` on any platform, Windows included, when building the Node CLI
 *   arguments for the server entry and data roots, then it runs `tsx/cli watch` with one
 *   `--exclude` glob per root, normalized to forward slashes, so a Workbench recompiling under
 *   the data root never restarts the server.
 * - Given `dev-prebuild.mjs`'s pnpm filter set, when resolved against the workspace, then it
 *   selects every runtime package (`server`, `cli`, `core`, `amsp`, `a2ui`, `theme-pack`,
 *   `library/cli`, and content/code plugins) while leaving out packages consumed from TypeScript
 *   source (`penguin-ui`, `penguin-web-plugin`, `penguin-hmr`, `skills`, non-CLI `library/*`),
 *   `@penguinharness/sandbox-*`, and `@penguinharness/penguin-testing-electron`.
 * - Given workspace consumers of `@prismshadow/penguin-ui`, when resolving their installed
 *   `node_modules/@prismshadow/penguin-ui` paths, then every consumer links directly to
 *   `packages/ui` rather than an injected copy lacking `src/`, and `verifyUiWorkspaceLink`
 *   refuses a root whose link points elsewhere.
 * - Given `buildInputHash` and `outputsReady`, when inputs in the prebuilt closure change or a
 *   required output is missing, then freshness invalidates, whereas web/UI-only edits and
 *   generated build outputs do not change `buildInputHash`.
 * - Given `pnpm-lock.yaml` is rewritten during `pnpm install`, when `lockfileHash` is read after
 *   the write, then it returns the post-install digest rather than a stale pre-install digest.
 */
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import {
  DEV_PREBUILD_FILTERS,
  buildInputHash,
  lockfileHash,
  outputsReady,
  verifyUiWorkspaceLink,
} from "../../../scripts/dev-prebuild.mjs";
import { devServerArgs } from "../../../scripts/dev-server.mjs";

const cliDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(cliDir, "..", "..");

const readScripts = (pkgPath: string): Record<string, string> =>
  (JSON.parse(readFileSync(pkgPath, "utf8")) as { scripts?: Record<string, string> }).scripts ?? {};

const cliPkg = JSON.parse(readFileSync(path.join(cliDir, "package.json"), "utf8")) as {
  bin: Record<string, string | undefined>;
};

const binEntry = cliPkg.bin.penguin;
if (binEntry === undefined) throw new Error("packages/cli/package.json declares no penguin bin");

/** `./dist/penguin.js` -> `penguin.ts`: the source file the bin is built from. */
const entrySource = `${path.basename(binEntry, ".js")}.ts`;

describe("dev runner entry", () => {
  it("is the source file the penguin bin is built from", () => {
    expect(entrySource).toBe("penguin.ts");
  });

  it.each([
    ["repo root", path.join(repoRoot, "package.json"), `packages/cli/src/${entrySource}`],
    ["packages/cli", path.join(cliDir, "package.json"), `src/${entrySource}`],
  ])("%s runs it through tsx", (_name, pkgPath, expected) => {
    const script = readScripts(pkgPath).penguin;
    expect(script).toBeDefined();
    expect(script).toContain(`tsx ${expected}`);
  });
});

describe("dev-server watcher arguments", () => {
  const fakeTsxCliPath = path.join(repoRoot, "node_modules", "tsx", "dist", "cli.mjs");
  const fakeResolve = (): string => pathToFileURL(fakeTsxCliPath).href;

  it("runs tsx/cli watch with forward-slash data-root exclusions on every platform", () => {
    const args = devServerArgs(
      ["src/index.ts"],
      new Set(["/tmp/dev-data", "C:\\Users\\dev\\.penguin\\dev-data"]),
      fakeResolve,
    );
    expect(args).toEqual([
      fakeTsxCliPath,
      "watch",
      "--exclude",
      "/tmp/dev-data/**",
      "--exclude",
      "C:/Users/dev/.penguin/dev-data/**",
      "src/index.ts",
    ]);
  });
});

function listPrebuildSelection(): Set<string> {
  const args = [...DEV_PREBUILD_FILTERS, "list", "--recursive", "--depth", "-1", "--json"];
  const json =
    process.platform === "win32"
      ? execFileSync(["pnpm", ...args.map((arg) => `"${arg}"`)].join(" "), {
          cwd: repoRoot,
          encoding: "utf8",
          shell: true,
        })
      : execFileSync("pnpm", args, { cwd: repoRoot, encoding: "utf8" });
  return new Set((JSON.parse(json) as { name: string }[]).map((project) => project.name));
}

describe("dev-prebuild workspace selection", () => {
  it("builds runtime packages and plugins while skipping source-consumed and test-only packages", () => {
    const selected = listPrebuildSelection();

    for (const required of [
      "@prismshadow/penguin-server",
      "@prismshadow/penguin-cli",
      "@prismshadow/penguin-core",
      "@prismshadow/amsp",
      "@prismshadow/a2ui",
      "@prismshadow/penguin-theme-pack",
      "@prismshadow/penguin-library-cli",
    ]) {
      expect(selected.has(required), `${required} must be built by dev-prebuild`).toBe(true);
    }

    for (const excluded of [
      "@prismshadow/penguin-web",
      "@prismshadow/penguin-ui",
      "@prismshadow/penguin-web-plugin",
      "@prismshadow/penguin-hmr",
      "@prismshadow/skills",
      "@penguinharness/penguin-testing-electron",
    ]) {
      expect(selected.has(excluded), `${excluded} should be excluded from dev-prebuild`).toBe(
        false,
      );
    }

    const serverPaths = new Set(
      Object.keys(
        (
          JSON.parse(
            readFileSync(path.join(repoRoot, "packages/server/tsconfig.json"), "utf8"),
          ) as {
            compilerOptions?: { paths?: Record<string, string[]> };
          }
        ).compilerOptions?.paths ?? {},
      ).map((key) => key.replace(/\/\*$/, "")),
    );
    const webOnlyDeps = new Set([
      "@prismshadow/penguin-ui",
      "@prismshadow/penguin-web-plugin",
      ...readdirSync(path.join(repoRoot, "library"))
        .filter(
          (name) =>
            name !== "cli" && existsSync(path.join(repoRoot, "library", name, "package.json")),
        )
        .map((name) => `@prismshadow/penguin-library-${name}`),
    ]);

    for (const rel of [
      "packages/server/package.json",
      "packages/cli/package.json",
      "packages/web/package.json",
    ]) {
      const manifest = JSON.parse(readFileSync(path.join(repoRoot, rel), "utf8")) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      for (const [dep, spec] of Object.entries({
        ...manifest.dependencies,
        ...manifest.devDependencies,
      })) {
        if (!spec.startsWith("workspace:")) continue;
        if (
          dep.startsWith("@penguinharness/sandbox-") ||
          dep === "@penguinharness/penguin-testing-electron"
        ) {
          expect(selected.has(dep), `${dep} should be excluded from dev-prebuild`).toBe(false);
          continue;
        }
        const sourceConsumed =
          dep === "@prismshadow/penguin-ui" ||
          dep === "@prismshadow/penguin-web-plugin" ||
          (rel === "packages/server/package.json" && serverPaths.has(dep)) ||
          (rel === "packages/web/package.json" && webOnlyDeps.has(dep));
        if (sourceConsumed && dep !== "@prismshadow/penguin-library-cli") {
          expect(selected.has(dep), `${dep} is source-consumed and should be skipped`).toBe(false);
        } else {
          expect(selected.has(dep), `${rel} workspace dependency ${dep} must be built`).toBe(true);
        }
      }
    }
  });

  it("keeps @prismshadow/penguin-ui linked to packages/ui across consumers and refuses an injected copy", () => {
    const uiReal = realpathSync(path.join(repoRoot, "packages", "ui"));
    for (const consumer of [
      "packages/web",
      "packages/landing",
      "packages/docs",
      "packages/ui-gallery",
      "packages/server",
      "library/messaging",
    ]) {
      const link = path.join(repoRoot, consumer, "node_modules", "@prismshadow", "penguin-ui");
      expect(realpathSync(link), `${consumer} must link to packages/ui, not an injected copy`).toBe(
        uiReal,
      );
    }
    expect(verifyUiWorkspaceLink(repoRoot)).toBe(true);

    const tmp = mkdtempSync(path.join(os.tmpdir(), "penguin-ui-link-"));
    try {
      const fakeUi = path.join(tmp, "packages", "ui");
      const injectedCopy = path.join(tmp, "node_modules", ".pnpm", "injected-ui");
      const serverScope = path.join(tmp, "packages", "server", "node_modules", "@prismshadow");
      mkdirSync(fakeUi, { recursive: true });
      mkdirSync(injectedCopy, { recursive: true });
      mkdirSync(serverScope, { recursive: true });
      symlinkSync(injectedCopy, path.join(serverScope, "penguin-ui"), "junction");
      expect(verifyUiWorkspaceLink(tmp)).toBe(false);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("tracks closure inputs in buildInputHash and verifies required outputs in outputsReady", () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "penguin-prebuild-cache-"));
    try {
      const write = (rel: string, content: string) => {
        const target = path.join(tmp, rel);
        mkdirSync(path.dirname(target), { recursive: true });
        writeFileSync(target, content);
      };
      for (const rel of [
        "packages/amsp/dist/index.js",
        "packages/amsp/dist/browser/source.js",
        "packages/a2ui/dist/index.js",
        "packages/core/dist/index.js",
        "packages/core/dist/penguin-kit/cli.js",
        "library/cli/dist/index.js",
        "packages/theme-pack/dist/index.js",
        "packages/server/dist/index.js",
        "packages/server/dist/cli/index.js",
        "packages/server/src/ifaces.json",
        "packages/server/plugins/package.json",
        "packages/cli/dist/penguin.js",
        "packages/cli/src/ifaces.json",
        "plugins/goal/package.json",
        "plugins/goal/ifaces.json",
      ]) {
        write(rel, rel.endsWith(".json") ? "{}" : "export {};\n");
      }
      write("packages/server/src/app.ts", "export const v = 1;\n");
      write("library/db/src/index.ts", "export const db = 1;\n");
      write("packages/web/src/App.tsx", "export const app = 1;\n");
      write("packages/ui/src/Button.tsx", "export const btn = 1;\n");

      expect(outputsReady(tmp)).toBe(true);
      const base = buildInputHash(tmp);

      write("packages/web/src/App.tsx", "export const app = 2;\n");
      write("packages/ui/src/Button.tsx", "export const btn = 2;\n");
      write("packages/server/src/ifaces.json", '{"changed":true}');
      write("packages/cli/src/cli-modules.gen.ts", "export const m = 1;\n");
      write("packages/core/dist/index.js", "export const rebuilt = true;\n");
      expect(buildInputHash(tmp)).toBe(base);

      write("library/db/src/index.ts", "export const db = 2;\n");
      expect(buildInputHash(tmp)).not.toBe(base);

      rmSync(path.join(tmp, "packages/server/plugins/package.json"));
      expect(outputsReady(tmp)).toBe(false);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("recomputes lockfileHash from current pnpm-lock.yaml contents after an install rewrite", () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "penguin-lock-hash-"));
    try {
      const lockPath = path.join(tmp, "pnpm-lock.yaml");
      writeFileSync(lockPath, "lockfileVersion: '9.0'\nimporters: {}\n");
      const before = lockfileHash(tmp);
      writeFileSync(lockPath, "lockfileVersion: '9.0'\nimporters:\n  .: {}\n");
      const after = lockfileHash(tmp);
      expect(after).not.toBe(before);
      expect(lockfileHash(tmp)).toBe(after);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
