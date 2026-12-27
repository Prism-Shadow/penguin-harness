/**
 * Downloads, verifies (sha512), and extracts release manifest packages strictly through
 * `@prismshadow/penguin-library-plugin` (`registry-fetch.ts`, `tarball.ts`, `install.ts`).
 */
import { createHash } from "node:crypto";
import { createWriteStream, existsSync } from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { digestOf, sameDigest } from "@prismshadow/penguin-library-plugin/install";
import {
  fetchableAddress,
  fetchStream,
  TARBALL_STALL_MS,
} from "@prismshadow/penguin-library-plugin/registry-fetch";
import { extractTarballToDirectory } from "@prismshadow/penguin-library-plugin/tarball";
import type { ReleasePackage } from "./manifest.js";

export const INSTALL_RECEIPT_FILE = ".penguin-install.json";

export interface InstallReceipt {
  readonly name: string;
  readonly version: string;
  readonly integrity: string;
}

export interface FetchPackageOptions {
  registry: string;
  stageDir: string;
  fetchImpl?: typeof fetch;
  stallMs?: number;
}

/** Standard npm registry tarball URL for `<name>@<version>`. */
export function packageTarballUrl(
  registry: string,
  pkg: Pick<ReleasePackage, "name" | "version">,
): string {
  const base = registry.replace(/\/+$/, "");
  const short = pkg.name.includes("/") ? pkg.name.split("/")[1]! : pkg.name;
  return `${base}/${pkg.name}/-/${short}-${pkg.version}.tgz`;
}

/**
 * Converts a stock dual-graph `role: "library"` extract carrying `dist/app-plugin.js` into the
 * 3-file slim runtime layout (`package.json` with `penguinHostShared: true`, `ifaces.json`, and
 * single-file `dist/index.js`) so manifest-installed libraries resolve host-shared modules without
 * retaining orphan chunks or external workspace imports.
 */
async function stageSlimLibraryExtract(extractDir: string): Promise<void> {
  const slimEntry = path.join(extractDir, "dist", "app-plugin.js");
  const ifacesPath = path.join(extractDir, "ifaces.json");
  const pkgJsonPath = path.join(extractDir, "package.json");
  if (!existsSync(slimEntry) || !existsSync(ifacesPath) || !existsSync(pkgJsonPath)) return;
  const rawPkg = JSON.parse(await fsp.readFile(pkgJsonPath, "utf8")) as Record<string, unknown>;
  const [entryBytes, ifacesBytes] = await Promise.all([
    fsp.readFile(slimEntry),
    fsp.readFile(ifacesPath),
  ]);
  delete rawPkg.dependencies;
  delete rawPkg.devDependencies;
  delete rawPkg.optionalDependencies;
  delete rawPkg.peerDependencies;
  delete rawPkg.types;
  delete rawPkg.typesVersions;
  rawPkg.main = "./dist/index.js";
  rawPkg.exports = {
    ".": "./dist/index.js",
    "./package.json": "./package.json",
    "./ifaces.json": "./ifaces.json",
  };
  rawPkg.files = ["dist/index.js", "ifaces.json"];
  rawPkg.penguinHostShared = true;
  for (const entry of await fsp.readdir(extractDir)) {
    await fsp.rm(path.join(extractDir, entry), { recursive: true, force: true });
  }
  await fsp.mkdir(path.join(extractDir, "dist"), { recursive: true });
  await fsp.writeFile(pkgJsonPath, `${JSON.stringify(rawPkg, null, 2)}\n`, { mode: 0o644 });
  await fsp.writeFile(ifacesPath, ifacesBytes, { mode: 0o644 });
  await fsp.writeFile(path.join(extractDir, "dist", "index.js"), entryBytes, { mode: 0o644 });
}

/**
 * Validates that a `role: "web"` extract contains `index.html` (either under `dist/` or at its
 * root) and normalizes `extractDir` to hold the ready-to-serve static web tree directly.
 */
async function stageWebExtract(pkg: ReleasePackage, extractDir: string): Promise<void> {
  const distDir = path.join(extractDir, "dist");
  if (existsSync(path.join(distDir, "index.html"))) {
    const lifted = `${extractDir}.web-lift`;
    await fsp.rm(lifted, { recursive: true, force: true });
    await fsp.rename(distDir, lifted);
    await fsp.rm(extractDir, { recursive: true, force: true });
    await fsp.rename(lifted, extractDir);
    return;
  }
  if (!existsSync(path.join(extractDir, "index.html"))) {
    throw new Error(`${pkg.name}@${pkg.version}: web package contains no index.html`);
  }
}

/**
 * Streams a pinned release package from `registry`, checks its exact sha512 integrity before
 * unpacking, and extracts it safely into `destDir` using `library/plugin/tarball.ts`.
 */
export async function fetchAndExtractPackage(
  pkg: ReleasePackage,
  destDir: string,
  opts: FetchPackageOptions,
): Promise<void> {
  const expected = digestOf(pkg.integrity);
  if (expected === null) {
    throw new Error(`${pkg.name}@${pkg.version}: unsupported integrity ${pkg.integrity}`);
  }
  const url = packageTarballUrl(opts.registry, pkg);
  if (!fetchableAddress(url)) {
    throw new Error(`${pkg.name}@${pkg.version}: refused registry address ${url}`);
  }

  await fsp.mkdir(opts.stageDir, { recursive: true });
  const tgzPath = path.join(
    opts.stageDir,
    `${pkg.name.replace(/[^a-z0-9._-]/gi, "_")}-${pkg.version}-${Date.now()}.tgz`,
  );
  const hash = createHash("sha512");
  const out = createWriteStream(tgzPath);

  try {
    await fetchStream(
      url,
      {
        fetch: opts.fetchImpl ?? globalThis.fetch,
        timeoutMs: opts.stallMs ?? TARBALL_STALL_MS,
        stallMs: opts.stallMs ?? TARBALL_STALL_MS,
      },
      async (chunk) => {
        hash.update(chunk);
        if (!out.write(chunk)) {
          await new Promise<void>((resolve, reject) => {
            const onDrain = () => {
              out.off("error", onErr);
              resolve();
            };
            const onErr = (err: Error) => {
              out.off("drain", onDrain);
              reject(err);
            };
            out.once("drain", onDrain);
            out.once("error", onErr);
          });
        }
      },
    );
    await new Promise<void>((resolve, reject) => {
      out.end(() => resolve());
      out.once("error", reject);
    });

    const actual = hash.digest("base64");
    if (!sameDigest(actual, expected)) {
      throw new Error(`${pkg.name}@${pkg.version}: sha512 integrity mismatch`);
    }

    const tmpExtract = `${destDir}.extract-${Date.now()}`;
    await fsp.rm(tmpExtract, { recursive: true, force: true });
    await fsp.mkdir(tmpExtract, { recursive: true });
    try {
      await extractTarballToDirectory(tgzPath, tmpExtract);
      if (pkg.role === "library") {
        await stageSlimLibraryExtract(tmpExtract);
      } else if (pkg.role === "web") {
        await stageWebExtract(pkg, tmpExtract);
      }
      if (pkg.role !== "web") {
        const receipt: InstallReceipt = {
          name: pkg.name,
          version: pkg.version,
          integrity: pkg.integrity,
        };
        await fsp.writeFile(
          path.join(tmpExtract, INSTALL_RECEIPT_FILE),
          `${JSON.stringify(receipt, null, 2)}\n`,
          { mode: 0o644 },
        );
      }
      await fsp.mkdir(path.dirname(destDir), { recursive: true });
      await fsp.rm(destDir, { recursive: true, force: true });
      await fsp.rename(tmpExtract, destDir);
    } catch (err) {
      await fsp.rm(tmpExtract, { recursive: true, force: true }).catch(() => {});
      throw err;
    }
  } finally {
    out.destroy();
    await fsp.rm(tgzPath, { force: true }).catch(() => {});
  }
}
