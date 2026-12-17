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
 *   selects every workspace dependency declared by `packages/server`, `packages/cli`, and
 *   `packages/web` (including `@prismshadow/amsp` and `@prismshadow/penguin-library-*`) while
 *   excluding `@prismshadow/penguin-ui`, `@prismshadow/penguin-web`, and the native
 *   `@penguinharness/sandbox-*` backends.
 * - Given workspace consumers of `@prismshadow/penguin-ui`, when resolving their installed
 *   `node_modules/@prismshadow/penguin-ui` paths, then every consumer links directly to
 *   `packages/ui` rather than an injected copy lacking `src/`, and `verifyUiWorkspaceLink`
 *   refuses a root whose link points elsewhere.
 * - Given the server, domain libraries (`library/*`, except `library/toolchain`), `packages/hmr`,
 *   `packages/skills`, and `packages/theme-pack`, when `dev-prebuild.mjs` builds with
 *   `PENGUIN_BUILD_JS_ONLY=1`, then every one of their `tsup.config.ts` files gates `dts` on
 *   `PENGUIN_BUILD_JS_ONLY`.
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
  lockfileHash,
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

describe("dev-prebuild workspace selection", () => {
  it("builds every workspace dependency of server, cli, and web except ui and sandbox backends", () => {
    const selected = new Set(
      (
        JSON.parse(
          execFileSync(
            "pnpm",
            [...DEV_PREBUILD_FILTERS, "list", "--recursive", "--depth", "-1", "--json"],
            {
              cwd: repoRoot,
              encoding: "utf8",
              shell: process.platform === "win32",
            },
          ),
        ) as { name: string }[]
      ).map((project) => project.name),
    );

    expect(selected.has("@prismshadow/penguin-server")).toBe(true);
    expect(selected.has("@prismshadow/penguin-cli")).toBe(true);
    expect(selected.has("@prismshadow/penguin-web")).toBe(false);
    expect(selected.has("@prismshadow/penguin-ui")).toBe(false);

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
        if (dep === "@prismshadow/penguin-ui" || dep.startsWith("@penguinharness/sandbox-")) {
          expect(selected.has(dep), `${dep} should be excluded from dev-prebuild`).toBe(false);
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
      const webScope = path.join(tmp, "packages", "web", "node_modules", "@prismshadow");
      mkdirSync(fakeUi, { recursive: true });
      mkdirSync(injectedCopy, { recursive: true });
      mkdirSync(webScope, { recursive: true });
      symlinkSync(injectedCopy, path.join(webScope, "penguin-ui"), "junction");
      expect(verifyUiWorkspaceLink(tmp)).toBe(false);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("gates declaration builds on PENGUIN_BUILD_JS_ONLY across server, hmr, skills, theme-pack, and domain libraries", () => {
    const jsOnlyConfigs = [
      "packages/server/tsup.config.ts",
      "packages/hmr/tsup.config.ts",
      "packages/skills/tsup.config.ts",
      "packages/theme-pack/tsup.config.ts",
      ...readdirSync(path.join(repoRoot, "library"))
        .filter(
          (name) =>
            name !== "toolchain" &&
            existsSync(path.join(repoRoot, "library", name, "tsup.config.ts")),
        )
        .map((name) => `library/${name}/tsup.config.ts`),
    ];
    for (const rel of jsOnlyConfigs) {
      const content = readFileSync(path.join(repoRoot, rel), "utf8");
      expect(content, `${rel} must honor PENGUIN_BUILD_JS_ONLY`).toContain("PENGUIN_BUILD_JS_ONLY");
      expect(content, `${rel} must not hardcode unconditional dts: true`).not.toMatch(
        /\bdts:\s*true\b/,
      );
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
