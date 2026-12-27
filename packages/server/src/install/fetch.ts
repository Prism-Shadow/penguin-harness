/**
 * Downloads, verifies (sha512), and extracts release manifest packages strictly through
 * `@prismshadow/penguin-library-plugin` (`registry-fetch.ts`, `tarball.ts`, `install.ts`).
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { atomicWriteStream } from "@prismshadow/penguin-core/atomic-write";
import { digestOf, sameDigest } from "@prismshadow/penguin-library-plugin/install";
import {
  fetchableAddress,
  fetchStream,
  TARBALL_STALL_MS,
} from "@prismshadow/penguin-library-plugin/registry-fetch";
import { extractTarballToDirectory } from "@prismshadow/penguin-library-plugin/tarball";
import { stageAppPlugin } from "../../../../scripts/lib/app-plugins.mjs";
import type { ReleasePackage } from "../../../../scripts/lib/release-manifest.mjs";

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
  const work = await fsp.mkdtemp(path.join(opts.stageDir, "fetch-"));
  const tgzPath = path.join(work, "package.tgz");
  const hash = createHash("sha512");
  const stallMs = opts.stallMs ?? TARBALL_STALL_MS;
  try {
    await atomicWriteStream(tgzPath, async (writer) => {
      await fetchStream(
        url,
        { fetch: opts.fetchImpl ?? globalThis.fetch, timeoutMs: stallMs, stallMs },
        async (chunk) => {
          hash.update(chunk);
          await writer.write(chunk);
        },
      );
      if (!sameDigest(hash.digest("base64"), expected)) {
        throw new Error(`${pkg.name}@${pkg.version}: sha512 integrity mismatch`);
      }
    });

    const unpacked = path.join(work, "unpacked");
    await fsp.mkdir(unpacked);
    await extractTarballToDirectory(tgzPath, unpacked);
    let artifact = unpacked;
    if (pkg.role === "library") {
      artifact = await stageAppPlugin(unpacked, path.join(work, "runtime"));
    }
    if (pkg.role === "web") {
      const dist = path.join(unpacked, "dist");
      if (existsSync(path.join(dist, "index.html"))) artifact = dist;
      if (!existsSync(path.join(artifact, "index.html"))) {
        throw new Error(`${pkg.name}@${pkg.version}: web package contains no index.html`);
      }
    } else {
      const { name, version, integrity } = pkg;
      await fsp.writeFile(
        path.join(artifact, INSTALL_RECEIPT_FILE),
        `${JSON.stringify({ name, version, integrity }, null, 2)}\n`,
        { mode: 0o644 },
      );
    }
    await fsp.mkdir(path.dirname(destDir), { recursive: true });
    await fsp.rm(destDir, { recursive: true, force: true });
    await fsp.rename(artifact, destDir);
  } finally {
    await fsp.rm(work, { recursive: true, force: true }).catch(() => {});
  }
}
