/**
 * The pre-generated base Markdown documentation bundle (`guides/` + AST-generated `reference/base/`)
 * that ships beside the server so runtime `$PENGUIN_HOME/docs` hot-updates work identically in dev,
 * npm installs, Desktop builds, and hot pushes without running the TypeScript compiler at runtime.
 * Active plugins supply their own pre-generated `docs/` directories via contribution slots.
 *
 * Follows the exact same distribution contract as `scripts/market-covers.mjs`:
 * - Built by `pnpm --filter @prismshadow/penguin-docs build:markdown` into `packages/docs/references/dist/docs-bundle/`.
 * - Copied by `packages/server/tsup.config.ts` into `packages/server/dist/docs-bundle/`.
 * - Copied by `packages/desktop/scripts/build-assets.mjs` into desktop `dist/docs-bundle/`.
 * - Packed by `scripts/deploy.mjs` into `archives/docs-bundle.tgz` (read via `hmr.assetsDir()`).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/** The folder's name beside every bundle. */
export const DOCS_BUNDLE_NAME = "docs-bundle";

/** Where the built bundle lives in the repository, relative to its root. */
export const DOCS_BUNDLE_SOURCE = "packages/docs/references/dist/docs-bundle";

/** Every file in the bundle, as POSIX relative paths, sorted; empty when missing. */
export function docsBundleFiles(repoRoot) {
  const root = path.join(repoRoot, DOCS_BUNDLE_SOURCE);
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"),
    )
    .sort();
}

/** Ensures `packages/docs/references/dist/docs-bundle/bundle-meta.json` exists, building it if absent or `rebuild` is true. */
export function ensureDocsBundle(repoRoot, { rebuild = false } = {}) {
  const metaFile = path.join(repoRoot, DOCS_BUNDLE_SOURCE, "bundle-meta.json");
  if (!rebuild && fs.existsSync(metaFile)) return docsBundleFiles(repoRoot);
  const windows = process.platform === "win32";
  execFileSync("pnpm", ["--filter", "@prismshadow/penguin-docs", "build:markdown"], {
    cwd: repoRoot,
    stdio: "inherit",
    shell: windows,
  });
  return docsBundleFiles(repoRoot);
}

/** Copies the bundle to `<destDir>/docs-bundle/`, replacing what is there; builds it first if missing. */
export function copyDocsBundle(repoRoot, destDir, options = {}) {
  const files = ensureDocsBundle(repoRoot, options);
  if (files.length === 0) {
    throw new Error(
      `${DOCS_BUNDLE_SOURCE} is missing or empty: the build would ship no docs bundle`,
    );
  }
  const dest = path.join(destDir, DOCS_BUNDLE_NAME);
  fs.rmSync(dest, { recursive: true, force: true });
  for (const rel of files) {
    const to = path.join(dest, ...rel.split("/"));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(repoRoot, DOCS_BUNDLE_SOURCE, ...rel.split("/")), to);
  }
  return files;
}
