/**
 * Downloads, verifies (sha512), and extracts release manifest packages strictly through
 * `@prismshadow/penguin-library-plugin` (`registry-fetch.ts`, `tarball.ts`, `install.ts`).
 */
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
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
