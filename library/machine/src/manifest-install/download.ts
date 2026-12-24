/**
 * Shared SHA-512 blob fetcher, tarball extractor, and minimal runtime+host staging primitive.
 * Used by `bootstrap.ts` (`installer.mjs`), `stage.ts`, and `onboarding-bundle.ts`.
 * Deliberately free of `carried-store`, native locks, `library/workbench`, and `packages/hmr`.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import * as tar from "tar";
import { atomicWriteStream } from "@prismshadow/penguin-core/atomic-write";
import { isSupportedTarget, parseManifest, type Manifest, type ManifestEntry } from "./manifest.js";

export const INSTALL_DIRS = ["bin", "lib", "web", "node"] as const;
export const APP_PLUGIN_DIR = "lib/node_modules/@prismshadow/penguin-server/dist/app-plugins";
export const SERVER_DIST = "lib/node_modules/@prismshadow/penguin-server/dist";
export const SERVER_ENTRY = "lib/dist/server.js";
export const MACHINE_INSTALL_DIST =
  "lib/node_modules/@prismshadow/penguin-library-machine/dist/manifest-install";
export const INSTALL_CLI_ENTRY = `${MACHINE_INSTALL_DIST}/cli.js`;
export const ONBOARDING_BUNDLE_ENTRY = `${MACHINE_INSTALL_DIST}/onboarding-bundle.js`;
export const ONBOARDING_WORKBENCH_DIR =
  "lib/plugins/node_modules/@penguinharness/onboarding/workbenches/onboarding";

const isLoopback = (h: string): boolean =>
  h === "127.0.0.1" || h === "localhost" || h === "::1" || h === "[::1]";

export async function lstatOrNull(targetPath: string): Promise<fs.Stats | null> {
  try {
    return await fsp.lstat(targetPath);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === "ENOENT" || code === "ENOTDIR") return null;
    throw err;
  }
}

function assertAllowedUrl(url: URL): void {
  const ok =
    !url.username &&
    !url.password &&
    (url.protocol === "https:" || (url.protocol === "http:" && isLoopback(url.hostname)));
  if (!ok) throw new Error(`refused release URL: ${url}`);
}

export function validateRegistryBase(raw: string): string {
  const url = new URL(raw);
  assertAllowedUrl(url);
  if (url.search || url.hash) throw new Error(`REGISTRY_BASE must not carry query or hash: ${raw}`);
  return url.toString().replace(/\/+$/, "");
}

async function fetchRelease(url: URL, signal?: AbortSignal): Promise<Response> {
  assertAllowedUrl(url);
  const res = await fetch(url, { signal });
  if (!res.ok || !res.body) {
    await res.body?.cancel().catch(() => {});
    throw new Error(`failed to fetch ${url} (HTTP ${res.status})`);
  }
  assertAllowedUrl(new URL(res.url || url.toString()));
  return res;
}

export async function readManifestBytes(spec: string): Promise<Uint8Array> {
  if (!spec.includes("://")) return fsp.readFile(spec);
  const url = new URL(spec);
  if (url.protocol === "file:") return fsp.readFile(url);
  const res = await fetchRelease(url, AbortSignal.timeout(30_000));
  return new Uint8Array(await res.arrayBuffer());
}

/** Reads manifest + registry + runtime pin from `PENGUIN_INSTALL_*` environment. */
export async function readReleaseFromEnv(env = process.env): Promise<{
  release: Manifest;
  registry: string;
  installDir: string;
  home: string;
  cacheDir: string;
}> {
  const {
    PENGUIN_INSTALL_MANIFEST: spec,
    PENGUIN_INSTALL_REGISTRY: registryRaw,
    PENGUIN_INSTALL_DIR: installDir,
    PENGUIN_HOME: home,
    PENGUIN_INSTALL_CACHE: cacheDir,
    PENGUIN_INSTALL_RUNTIME_VERSION: rtVer,
    PENGUIN_INSTALL_RUNTIME_INTEGRITY: rtInt,
  } = env;
  if (!spec || !registryRaw || !installDir || !home || !cacheDir) {
    throw new Error("missing PENGUIN_INSTALL_{MANIFEST,REGISTRY,DIR,CACHE} or PENGUIN_HOME");
  }
  const registry = validateRegistryBase(registryRaw);
  const release = parseManifest(await readManifestBytes(spec), {
    expectedTarget: `${process.platform}-${process.arch}`,
  });
  if (rtVer && rtInt && (release.runtime.version !== rtVer || release.runtime.integrity !== rtInt)) {
    throw new Error("manifest runtime does not match bootstrap runtime pin");
  }
  return {
    release,
    registry,
    installDir: path.resolve(installDir),
    home: path.resolve(home),
    cacheDir: path.resolve(cacheDir),
  };
}

async function sha512OfFile(filePath: string): Promise<string> {
  const hash = createHash("sha512");
  for await (const chunk of fs.createReadStream(filePath)) hash.update(chunk);
  return `sha512-${hash.digest("base64")}`;
}

export async function ensureVerifiedBlob(
  entry: ManifestEntry,
  registry: string,
  cacheDir: string,
  signal?: AbortSignal,
): Promise<string> {
  const file = path.join(cacheDir, `sha512-${entry.blobKey}.tgz`);
  if ((await lstatOrNull(file))?.isFile() && (await sha512OfFile(file)) === entry.integrity) {
    return file;
  }
  await atomicWriteStream(
    file,
    async (writer) => {
      const res = await fetchRelease(new URL(`${registry}/blob/v1/sha512:${entry.blobKey}`), signal);
      const hash = createHash("sha512");
      for await (const chunk of res.body!) {
        hash.update(chunk);
        await writer.write(chunk);
      }
      if (`sha512-${hash.digest("base64")}` !== entry.integrity) {
        throw new Error(`SHA-512 mismatch for ${entry.name}@${entry.version}`);
      }
    },
    { mode: 0o644 & ~process.umask() },
  );
  return file;
}

/** Unpacks a SHA-512 verified release tarball (`package/` or `penguin/`), stripping its top segment. */
export async function unpackTarball(
  file: string,
  destDir: string,
  options?: { skipPackageManifest?: boolean },
): Promise<void> {
  await fsp.mkdir(destDir, { recursive: true, mode: 0o755 });
  await tar.x({
    file,
    cwd: destDir,
    strip: 1,
    strict: true,
    filter: options?.skipPackageManifest
      ? (entryPath) =>
          entryPath !== "penguin/package-manifest.json" &&
          entryPath !== "./penguin/package-manifest.json"
      : undefined,
  });
}

/** Stages ONLY `runtime` (`node/`) + `host` (`lib/`, `bin/`) + `lib/dist/server.js` into `stageDir/penguin`. */
export async function prepareHost(
  spec: string,
  registryBase: string,
  stageDir: string,
  cacheDir: string,
  options?: { expectedRuntime?: Pick<ManifestEntry, "version" | "integrity"> },
): Promise<{ release: Manifest; registry: string; root: string; discard: () => Promise<void> }> {
  const target = `${process.platform}-${process.arch}`;
  if (!isSupportedTarget(target) || process.platform === "win32") {
    throw new Error(`unsupported local staging platform: ${target}`);
  }
  const registry = validateRegistryBase(registryBase);
  const stage = path.resolve(stageDir);
  const cache = path.resolve(cacheDir);
  const release = parseManifest(await readManifestBytes(spec), { expectedTarget: target });
  const pin = options?.expectedRuntime;
  if (pin && (pin.integrity !== release.runtime.integrity || pin.version !== release.runtime.version)) {
    throw new Error("manifest runtime does not match bootstrap runtime pin");
  }
  await fsp.mkdir(cache, { recursive: true });
  const root = path.join(stage, "penguin");
  const discard = async () => {
    await fsp.rm(root, { recursive: true, force: true });
  };
  await discard();
  await fsp.mkdir(root, { recursive: true, mode: 0o755 });
  try {
    const runtimeFile = await ensureVerifiedBlob(release.runtime, registry, cache);
    await unpackTarball(runtimeFile, path.join(root, "node"));
    const nodeBin = await lstatOrNull(path.join(root, "node/bin/node"));
    if (!nodeBin?.isFile() || (nodeBin.mode & 0o111) === 0) {
      throw new Error("runtime package missing executable bin/node");
    }

    const hostFile = await ensureVerifiedBlob(release.host, registry, cache);
    await unpackTarball(hostFile, root, { skipPackageManifest: true });
    if (!(await lstatOrNull(path.join(root, SERVER_DIST, "index.js")))?.isFile()) {
      throw new Error(`${release.host.name} missing ${SERVER_DIST}/index.js`);
    }
    await fsp.mkdir(path.join(root, "lib/dist"), { recursive: true });
    await fsp.symlink(
      path.posix.relative("lib/dist", `${SERVER_DIST}/index.js`),
      path.join(root, SERVER_ENTRY),
    );
    return { release, registry, root, discard };
  } catch (error) {
    await discard();
    throw error;
  }
}
