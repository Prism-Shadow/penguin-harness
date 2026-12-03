/**
 * Single source of truth for CodeMode offline sandbox assets (`worker.js` and
 * `emscripten-module.wasm`).
 *
 * Compiles `packages/core/src/codemode/worker.ts` directly from TypeScript source via esbuild
 * (never assuming `packages/core/dist` was pre-built) and stages the QuickJS-NG release WASM
 * binary beside it so all four distribution targets (npm `packages/core` / `packages/server`,
 * standalone CLI `packages/cli`, Desktop `packages/desktop`, and HMR `archives/codemode.tgz`)
 * carry identical offline assets.
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const CODEMODE_DIR_NAME = "codemode";
export const CODEMODE_WORKER_FILENAME = "worker.js";
export const CODEMODE_WASM_FILENAME = "emscripten-module.wasm";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO_ROOT = path.resolve(HERE, "..");

function resolveEsbuild(repoRoot) {
  const candidates = [
    path.join(repoRoot, "packages", "core", "package.json"),
    path.join(repoRoot, "packages", "server", "package.json"),
    path.join(repoRoot, "packages", "cli", "package.json"),
    path.join(repoRoot, "package.json"),
  ];
  for (const manifest of candidates) {
    if (!fs.existsSync(manifest)) continue;
    try {
      return createRequire(manifest)("esbuild");
    } catch {
      // try next
    }
  }
  return createRequire(import.meta.url)("esbuild");
}

function resolveQuickJsWasmPath(repoRoot) {
  const coreManifest = path.join(repoRoot, "packages", "core", "package.json");
  const req = createRequire(coreManifest);
  return req.resolve("@jitl/quickjs-ng-wasmfile-release-sync/wasm");
}

function resolveTargetDir(destDir) {
  const resolved = path.resolve(destDir);
  if (path.basename(resolved) === "dist") {
    return path.join(resolved, CODEMODE_DIR_NAME);
  }
  return resolved;
}

/**
 * Compiles `packages/core/src/codemode/worker.ts` with esbuild into a self-contained ESM bundle
 * and copies `emscripten-module.wasm` into `destDir` (or `<destDir>/codemode` when `destDir` ends with `dist`).
 */
export async function buildCodemodeAssets(
  repoRoot = DEFAULT_REPO_ROOT,
  destDir = path.join(repoRoot, "packages", "core", "dist", CODEMODE_DIR_NAME),
) {
  const root = path.resolve(repoRoot);
  const outDir = resolveTargetDir(destDir);
  const workerEntry = path.join(
    root,
    "packages",
    "core",
    "src",
    "codemode",
    "worker.ts",
  );
  if (!fs.existsSync(workerEntry)) {
    throw new Error(`CodeMode worker source is missing at ${workerEntry}`);
  }

  const wasmSrc = resolveQuickJsWasmPath(root);
  if (!fs.existsSync(wasmSrc)) {
    throw new Error(`QuickJS-NG WASM binary is missing at ${wasmSrc}`);
  }

  await fsp.mkdir(outDir, { recursive: true });
  const workerOut = path.join(outDir, CODEMODE_WORKER_FILENAME);
  const wasmOut = path.join(outDir, CODEMODE_WASM_FILENAME);

  const esbuild = resolveEsbuild(root);
  await esbuild.build({
    entryPoints: [workerEntry],
    outfile: workerOut,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
    conditions: ["browser"],
    sourcemap: false,
    logLevel: "silent",
  });

  await fsp.copyFile(wasmSrc, wasmOut);

  const entries = [
    {
      rel: `${CODEMODE_DIR_NAME}/${CODEMODE_WORKER_FILENAME}`,
      abs: workerOut,
      exec: false,
    },
    {
      rel: `${CODEMODE_DIR_NAME}/${CODEMODE_WASM_FILENAME}`,
      abs: wasmOut,
      exec: false,
    },
  ];

  return {
    dir: outDir,
    workerPath: workerOut,
    wasmPath: wasmOut,
    entries,
  };
}

/**
 * Builds the CodeMode offline assets directly from TypeScript source and returns the archive
 * entries (`[{ rel: "codemode/worker.js", abs, exec: false }, { rel: "codemode/emscripten-module.wasm", abs, exec: false }]`).
 */
export async function codemodePayload(repoRoot = DEFAULT_REPO_ROOT) {
  const root = path.resolve(repoRoot);
  const stageDir = path.join(
    root,
    "packages",
    "core",
    "dist",
    CODEMODE_DIR_NAME,
  );
  const built = await buildCodemodeAssets(root, stageDir);
  const entries = [...built.entries];
  Object.defineProperty(entries, "entries", {
    value: entries,
    enumerable: false,
  });
  Object.defineProperty(entries, "dir", {
    value: built.dir,
    enumerable: false,
  });
  Object.defineProperty(entries, "cleanup", {
    value: async () => {},
    enumerable: false,
  });
  return entries;
}
