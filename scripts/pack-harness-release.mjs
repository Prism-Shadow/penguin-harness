#!/usr/bin/env node
/**
 * Compose an immutable release `manifest.json` from `RELEASE.json` and `INDEX.json`.
 * Usage: node scripts/pack-harness-release.mjs RELEASE.json INDEX.json OUT_DIR
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readRelease, ROLES, sha512Digest } from "../library/machine/src/manifest-install/manifest.ts";

const USAGE = "usage: node scripts/pack-harness-release.mjs RELEASE.json INDEX.json OUT_DIR";
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function check(cond, msg) {
  if (!cond) throw new Error(msg);
}

/** Resolve exact `RELEASE.json` selections against local `INDEX.json` into manifest.json v1. */
export function composeManifest(release, index) {
  const { version, target, main, packages } = readRelease(release);
  check(Array.isArray(index), "INDEX.json must be a JSON array");
  for (const [i, entry] of index.entries()) {
    check(
      typeof entry?.name === "string" && typeof entry?.version === "string",
      `INDEX.json[${i}] must be an object with string name and version`,
    );
  }

  for (const pkg of packages) {
    const { name, version, integrity } = pkg;
    check(
      integrity === undefined || sha512Digest(integrity),
      `non-canonical sha512 for ${name}@${version}`,
    );

    const matches = index.filter((e) => e.name === name && e.version === version);
    const yanked = matches.filter((e) => Boolean(e.yanked));
    const yankedDigests = new Set(yanked.map((e) => e.integrity).filter(Boolean));
    const usable = yanked.some((e) => typeof e.integrity !== "string" || !e.integrity)
      ? []
      : matches.filter((e) => !e.yanked && !yankedDigests.has(e.integrity));
    check(usable.length > 0, `${name}@${version} ${matches.length ? "is yanked" : "not found"}`);

    const digests = new Set();
    for (const e of usable) {
      check(sha512Digest(e.integrity), `${name}@${version}: non-canonical sha512 in index`);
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
    pkg.integrity ??= [...digests][0];
  }

  packages.sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || cmp(a.name, b.name));
  return `${JSON.stringify({ schemaVersion: 1, version, target, main, packages }, null, 2)}\n`;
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

if (
  process.argv[1] &&
  fs.existsSync(process.argv[1]) &&
  fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))
) {
  try {
    const args = process.argv.slice(2);
    check(args.length === 3, `expected 3 arguments\n${USAGE}`);
    console.log(packHarnessRelease({ releasePath: args[0], indexPath: args[1], outDir: args[2] }));
  } catch (err) {
    console.error(`error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
