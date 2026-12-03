import { Buffer } from "node:buffer";
import fs from "node:fs";
import fsp from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CODEMODE_PROTOCOL_VERSION } from "./protocol.js";

export const CODEMODE_WORKER_FILENAME = "worker.js";
export const CODEMODE_WASM_FILENAME = "emscripten-module.wasm";

export interface LoadedCodemodeAssets {
  readonly protocolVersion: number;
  readonly workerDataUrl: URL;
  readonly workerSourceBase64: string;
  readonly wasmModule: WebAssembly.Module;
  readonly wasmBytes: Uint8Array;
  readonly sourceDir: string;
}

const GLOBAL_ASSETS_DIR_SYMBOL = Symbol.for("penguin.codemode.assetsDir");

function getGlobalAssetsDir(): string | null {
  const val = (globalThis as Record<symbol, unknown>)[GLOBAL_ASSETS_DIR_SYMBOL];
  return typeof val === "string" && val.length > 0 ? val : null;
}

function setGlobalAssetsDir(dir: string | null): void {
  if (dir === null) {
    delete (globalThis as Record<symbol, unknown>)[GLOBAL_ASSETS_DIR_SYMBOL];
  } else {
    (globalThis as Record<symbol, unknown>)[GLOBAL_ASSETS_DIR_SYMBOL] = dir;
  }
}

let configuredAssetsDir: string | null = getGlobalAssetsDir();
let cachedAssets: LoadedCodemodeAssets | null = null;
let cachedAssetsPromise: Promise<LoadedCodemodeAssets> | null = null;

/**
 * Sets the preferred directory for CodeMode offline assets (e.g., from an unpacked HMR archive).
 * Changing the directory invalidates the lazy cache for future Worker spawns without affecting
 * already-spawned Workers, and propagates across multiple bundled copies of `@prismshadow/penguin-core`
 * in the same process via `Symbol.for("penguin.codemode.assetsDir")`.
 */
export function setCodemodeAssetsDir(dir: string | null | undefined): void {
  const normalized = dir ? path.resolve(dir) : null;
  setGlobalAssetsDir(normalized);
  if (normalized === configuredAssetsDir) {
    return;
  }
  configuredAssetsDir = normalized;
  cachedAssets = null;
  cachedAssetsPromise = null;
}

export function getCodemodeAssetsDir(): string | null {
  return getGlobalAssetsDir() ?? configuredAssetsDir;
}

export function resetCodemodeAssetCacheForTests(): void {
  setGlobalAssetsDir(null);
  configuredAssetsDir = null;
  cachedAssets = null;
  cachedAssetsPromise = null;
}

function hasBothAssetFiles(dir: string): boolean {
  try {
    return (
      fs.statSync(path.join(dir, CODEMODE_WORKER_FILENAME)).isFile() &&
      fs.statSync(path.join(dir, CODEMODE_WASM_FILENAME)).isFile()
    );
  } catch {
    return false;
  }
}

function candidateAssetDirs(): string[] {
  const candidates: string[] = [];
  const addCandidate = (dir: string | null | undefined) => {
    if (!dir) return;
    const resolved = path.resolve(dir);
    if (!candidates.includes(resolved)) {
      candidates.push(resolved);
    }
  };

  // 1. Pushed HMR assetsDir (module-local or cross-bundle process symbol)
  const effectiveConfigured = getCodemodeAssetsDir();
  if (effectiveConfigured) {
    addCandidate(effectiveConfigured);
    addCandidate(path.join(effectiveConfigured, "codemode"));
  }

  // 2. Module-relative sibling `codemode/`
  try {
    const modulePath = fileURLToPath(import.meta.url);
    const moduleDir = path.dirname(modulePath);
    addCandidate(path.join(moduleDir, "codemode"));
    addCandidate(moduleDir);
    addCandidate(path.resolve(moduleDir, "..", "codemode"));
    addCandidate(path.resolve(moduleDir, "..", "dist", "codemode"));
    addCandidate(path.resolve(moduleDir, "..", "..", "dist", "codemode"));
  } catch {
    // ignore if import.meta.url is not a file: URL
  }

  // 3. `realpath(process.argv[1])` sibling `codemode/`
  if (typeof process.argv[1] === "string" && process.argv[1].length > 0) {
    try {
      const entryReal = fs.realpathSync(process.argv[1]);
      const entryDir = path.dirname(entryReal);
      addCandidate(path.join(entryDir, "codemode"));
      addCandidate(path.resolve(entryDir, "..", "codemode"));
      addCandidate(path.resolve(entryDir, "..", "dist", "codemode"));
    } catch {
      // ignore if argv[1] does not exist on disk
    }
  }

  // 4. Core package / workspace fallback
  try {
    const req = createRequire(import.meta.url);
    const corePkgJson = req.resolve("@prismshadow/penguin-core/package.json");
    const coreRoot = path.dirname(corePkgJson);
    addCandidate(path.join(coreRoot, "dist", "codemode"));
  } catch {
    // ignore if not resolvable via package name
  }

  return candidates;
}

function syncFromGlobalAssetsDir(): void {
  const globalDir = getGlobalAssetsDir();
  if (globalDir !== configuredAssetsDir) {
    configuredAssetsDir = globalDir;
    cachedAssets = null;
    cachedAssetsPromise = null;
  }
}

/**
 * Resolves the directory on disk containing `worker.js` and `emscripten-module.wasm`,
 * or returns `null` if no pre-built directory exists.
 */
export function resolveCodemodeAssetsDir(): string | null {
  syncFromGlobalAssetsDir();
  for (const dir of candidateAssetDirs()) {
    if (hasBothAssetFiles(dir)) {
      return dir;
    }
  }
  return null;
}

async function buildDevWorkspaceFallback(): Promise<{
  workerCode: Buffer;
  wasmBuffer: Buffer;
  sourceDir: string;
}> {
  const modulePath = fileURLToPath(import.meta.url);
  const moduleDir = path.dirname(modulePath);
  const workerTsPath = path.join(moduleDir, "worker.ts");

  const req = createRequire(import.meta.url);
  const wasmPath = req.resolve("@jitl/quickjs-ng-wasmfile-release-sync/wasm");
  const wasmBuffer = await fsp.readFile(wasmPath);

  // Check if worker.js exists next to moduleDir or in ../dist/codemode
  for (const dir of candidateAssetDirs()) {
    const workerJsCandidate = path.join(dir, CODEMODE_WORKER_FILENAME);
    if (fs.existsSync(workerJsCandidate)) {
      const workerCode = await fsp.readFile(workerJsCandidate);
      return { workerCode, wasmBuffer, sourceDir: dir };
    }
  }

  if (!fs.existsSync(workerTsPath)) {
    throw new Error(
      `CodeMode offline assets (${CODEMODE_WORKER_FILENAME}, ${CODEMODE_WASM_FILENAME}) were not found in any candidate directory: ${candidateAssetDirs().join(", ")}`,
    );
  }

  // Dev/test fallback when running directly from TypeScript source before `pnpm build`
  const esbuildMod = (await import("esbuild")) as {
    build: (opts: Record<string, unknown>) => Promise<{
      outputFiles: Array<{ contents: Uint8Array }>;
    }>;
  };
  const result = await esbuildMod.build({
    entryPoints: [workerTsPath],
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
    conditions: ["browser"],
    write: false,
    logLevel: "silent",
  });

  const out = result.outputFiles[0];
  if (!out) {
    throw new Error("Failed to bundle codemode worker.ts via esbuild");
  }
  return {
    workerCode: Buffer.from(out.contents),
    wasmBuffer,
    sourceDir: moduleDir,
  };
}

async function loadAssetsInternal(): Promise<LoadedCodemodeAssets> {
  const resolvedDir = resolveCodemodeAssetsDir();
  let workerCode: Buffer;
  let wasmBuffer: Buffer;
  let sourceDir: string;

  if (resolvedDir) {
    sourceDir = resolvedDir;
    [workerCode, wasmBuffer] = await Promise.all([
      fsp.readFile(path.join(resolvedDir, CODEMODE_WORKER_FILENAME)),
      fsp.readFile(path.join(resolvedDir, CODEMODE_WASM_FILENAME)),
    ]);
  } else {
    const fallback = await buildDevWorkspaceFallback();
    workerCode = fallback.workerCode;
    wasmBuffer = fallback.wasmBuffer;
    sourceDir = fallback.sourceDir;
  }

  const workerSourceBase64 = workerCode.toString("base64");
  const workerDataUrl = new URL(`data:text/javascript;base64,${workerSourceBase64}`);
  const wasmBytes = new Uint8Array(
    wasmBuffer.buffer.slice(wasmBuffer.byteOffset, wasmBuffer.byteOffset + wasmBuffer.byteLength),
  );
  const wasmModule = await WebAssembly.compile(new Uint8Array(wasmBytes));

  const loaded: LoadedCodemodeAssets = Object.freeze({
    protocolVersion: CODEMODE_PROTOCOL_VERSION,
    workerDataUrl,
    workerSourceBase64,
    wasmModule,
    wasmBytes,
    sourceDir,
  });

  cachedAssets = loaded;
  return loaded;
}

/**
 * Lazily resolves, reads, and compiles the CodeMode Worker source and QuickJS-NG WASM binary.
 * Once loaded, both the `data:text/javascript;base64,...` URL and precompiled `WebAssembly.Module`
 * reside in memory, surviving POSIX in-place self-updates even if the installation directory is replaced.
 */
export async function loadCodemodeAssets(): Promise<LoadedCodemodeAssets> {
  syncFromGlobalAssetsDir();
  if (cachedAssets) {
    return cachedAssets;
  }
  if (!cachedAssetsPromise) {
    cachedAssetsPromise = loadAssetsInternal().catch((err) => {
      cachedAssetsPromise = null;
      throw err;
    });
  }
  return cachedAssetsPromise;
}
