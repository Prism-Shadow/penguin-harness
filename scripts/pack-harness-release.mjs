#!/usr/bin/env node
/**
 * Compose an immutable release `manifest.json` from `RELEASE.json` and `INDEX.json`.
 * Usage:
 *   node scripts/pack-harness-release.mjs RELEASE.json INDEX.json OUT_DIR
 *   node scripts/pack-harness-release.mjs --pack-host OUT_DIR
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  HOST_PREFIX,
  check,
  isCanonicalSha512,
  isObj,
  isSemver,
  isTarget,
  parseReleaseManifest,
} from "./lib/release-manifest.mjs";

const USAGE =
  "usage: node scripts/pack-harness-release.mjs RELEASE.json INDEX.json OUT_DIR\n" +
  "       node scripts/pack-harness-release.mjs --pack-host OUT_DIR";
const SERVER_PKG = "@prismshadow/penguin-server";

/** Only publishing resolves versions against INDEX.json and its yank history. */
export function composeManifest(release, index) {
  check(Array.isArray(index), "INDEX.json must be a JSON array");
  for (const [i, entry] of index.entries()) {
    check(
      isObj(entry) && typeof entry.name === "string" && typeof entry.version === "string",
      `INDEX.json[${i}] must be an object with string name and version`,
    );
  }
  const manifest = parseReleaseManifest(release, (name, version, integrity) => {
    const matches = index.filter((e) => e.name === name && e.version === version);
    const yanked = matches.filter((e) => Boolean(e.yanked));
    const yankedDigests = new Set(yanked.map((e) => e.integrity).filter(Boolean));
    const usable = yanked.some((e) => typeof e.integrity !== "string" || !e.integrity)
      ? []
      : matches.filter((e) => !e.yanked && !yankedDigests.has(e.integrity));
    check(usable.length > 0, `${name}@${version} ${matches.length ? "is yanked" : "not found"}`);

    const digests = new Set();
    for (const e of usable) {
      check(isCanonicalSha512(e.integrity), `${name}@${version}: non-canonical sha512 in index`);
      digests.add(e.integrity);
    }
    if (integrity !== undefined) {
      check(
        digests.has(integrity),
        `${name}@${version}: ${yankedDigests.has(integrity) ? "yanked" : "integrity mismatch"}`,
      );
    } else {
      check(digests.size === 1, `${name}@${version}: ambiguous (${digests.size} distinct digests)`);
    }
    return integrity ?? [...digests][0];
  });
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

function sameManifest(manifestPath, expected) {
  let st;
  try {
    st = fs.lstatSync(manifestPath);
  } catch (err) {
    if (err?.code === "ENOENT") return false;
    throw err;
  }
  check(st.isFile(), `refusing to overwrite non-file manifest: ${manifestPath}`);
  check(fs.readFileSync(manifestPath).equals(expected), `conflicting manifest: ${manifestPath}`);
  return true;
}

/** Compose and atomically publish immutable `OUT_DIR/manifest.json` for a release. */
export function packHarnessRelease({ releasePath, indexPath, outDir }) {
  const release = JSON.parse(fs.readFileSync(path.resolve(releasePath), "utf8"));
  const index = JSON.parse(fs.readFileSync(path.resolve(indexPath), "utf8"));
  const expected = Buffer.from(composeManifest(release, index), "utf8");
  const dir = path.resolve(outDir);
  const manifestPath = path.join(dir, "manifest.json");
  fs.mkdirSync(dir, { recursive: true });
  if (sameManifest(manifestPath, expected)) return manifestPath;

  const tmpDir = fs.mkdtempSync(path.join(dir, ".manifest-"));
  try {
    const tmpPath = path.join(tmpDir, "manifest.json");
    fs.writeFileSync(tmpPath, expected, { mode: 0o644 });
    try {
      fs.linkSync(tmpPath, manifestPath);
    } catch (err) {
      if (err?.code !== "EEXIST" || !sameManifest(manifestPath, expected)) throw err;
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  return manifestPath;
}

/**
 * Build a standalone, platform-specific `role: "host"` tarball (`@prismshadow/penguin-host-<os>-<arch>`)
 * reusing the hoisted production deploy pattern from `.github/workflows/release.yml`
 * (`pnpm --config.node-linker=hoisted --filter @prismshadow/penguin-server --prod deploy`).
 *
 * The deployed server stays under `package/server/` (preserving `@prismshadow/penguin-server`
 * in `server/package.json` so `serverPackageDir()` resolves unchanged), while the tarball root
 * carries the distinct `@prismshadow/penguin-host-<os>-<arch>@<version>` identity so it never
 * collides with ordinary npm `@prismshadow/penguin-server@<version>`. Duplicate manifest payloads
 * (`dist/app-plugins`, `web-dist`, and carried-store entries `dist/hmr/harness.json` +
 * `dist/hmr/store`) are stripped; declared exports such as `dist/hmr/manifest.js` stay intact.
 * Refuses targets other than the build host because `pnpm deploy` resolves native deps locally.
 */
export function packHostPackage({
  repoRoot = process.cwd(),
  target = `${process.platform}-${process.arch}`,
  outDir,
}) {
  const hostTarget = `${process.platform}-${process.arch}`;
  check(isTarget(target), `invalid host target: ${JSON.stringify(target)}`);
  check(
    target === hostTarget,
    `cannot pack host target ${target} on ${hostTarget}; pnpm deploy resolves native deps for the build host`,
  );
  const root = path.resolve(repoRoot);
  const serverPkgPath = path.join(root, "packages", "server", "package.json");
  const serverPkg = JSON.parse(fs.readFileSync(serverPkgPath, "utf8"));
  check(serverPkg.name === SERVER_PKG, `expected ${SERVER_PKG} at ${serverPkgPath}`);
  check(isSemver(serverPkg.version), `invalid ${SERVER_PKG} version: ${serverPkg.version}`);
  const serverDistEntry = path.join(root, "packages", "server", "dist", "index.js");
  check(
    fs.existsSync(serverDistEntry),
    `missing built server entry at ${serverDistEntry}; build ${SERVER_PKG} first`,
  );

  const name = `${HOST_PREFIX}${target}`;
  const version = serverPkg.version;
  const out = path.resolve(outDir);
  fs.mkdirSync(out, { recursive: true });
  const short = name.slice(name.indexOf("/") + 1);
  const filePath = path.join(out, `${short}-${version}.tgz`);

  const stage = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-host-pack-"));
  try {
    const pkgDir = path.join(stage, "package");
    const serverDir = path.join(pkgDir, "server");
    fs.mkdirSync(pkgDir, { recursive: true });
    execFileSync(
      "pnpm",
      ["--config.node-linker=hoisted", "--filter", SERVER_PKG, "--prod", "deploy", serverDir],
      { cwd: root, stdio: ["ignore", 2, 2] },
    );
    fs.rmSync(path.join(serverDir, "pnpm-workspace.yaml"), { force: true });
    for (const dup of [
      path.join("dist", "app-plugins"),
      path.join("dist", "hmr", "harness.json"),
      path.join("dist", "hmr", "store"),
      "web-dist",
    ]) {
      fs.rmSync(path.join(serverDir, dup), { recursive: true, force: true });
    }
    fs.writeFileSync(
      path.join(pkgDir, "package.json"),
      `${JSON.stringify(
        { name, version, private: true, type: "module", main: "./server/dist/index.js" },
        null,
        2,
      )}\n`,
      "utf8",
    );
    const tmpFilePath = `${filePath}.${process.pid}.tmp`;
    try {
      execFileSync("tar", ["-czf", tmpFilePath, "-C", stage, "package"]);
      fs.renameSync(tmpFilePath, filePath);
    } catch (err) {
      fs.rmSync(tmpFilePath, { force: true });
      throw err;
    }
    const bytes = fs.readFileSync(filePath);
    const integrity = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
    return { name, version, integrity, filePath, size: bytes.length };
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  fs.existsSync(process.argv[1]) &&
  fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))
) {
  try {
    const args = process.argv.slice(2);
    if (args[0] === "--pack-host") {
      check(args.length === 2, `expected --pack-host OUT_DIR\n${USAGE}`);
      console.log(JSON.stringify(packHostPackage({ outDir: args[1] }), null, 2));
    } else {
      check(args.length === 3, `expected 3 arguments\n${USAGE}`);
      console.log(
        packHarnessRelease({ releasePath: args[0], indexPath: args[1], outDir: args[2] }),
      );
    }
  } catch (err) {
    console.error(`error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
