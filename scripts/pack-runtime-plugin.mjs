#!/usr/bin/env node
/** Pack Linux x64 Node (>=24) + esbuild-bundled scripts/runtime/bootstrap.ts into a runtime plugin. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { packArchive } from "./asset-archives.mjs";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, "..");
const BOOTSTRAP_REL = "scripts/runtime/bootstrap.ts";
const PACKAGE_NAME = "@prismshadow/penguin-runtime-node-linux-x64";
const SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
let tmpSeq = 0;

async function writeAtomic(filePath, bytes) {
  const tmp = `${filePath}.${process.pid}.${++tmpSeq}.tmp`;
  try {
    await fsp.writeFile(tmp, bytes, { mode: 0o644 });
    await fsp.rename(tmp, filePath);
  } catch (err) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
}

async function readIfExists(filePath) {
  try {
    return await fsp.readFile(filePath);
  } catch (err) {
    if (err?.code === "ENOENT") return null;
    throw err;
  }
}

function bundleBootstrap() {
  // Repo-relative entry + minifyWhitespace keeps generator and pnpm paths out of the bundle bytes.
  const built = esbuild.buildSync({
    entryPoints: [BOOTSTRAP_REL],
    outfile: "bootstrap.mjs",
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node24",
    absWorkingDir: REPO_ROOT,
    minifyWhitespace: true,
    metafile: true,
    write: false,
  });
  for (const out of Object.values(built.metafile.outputs)) {
    for (const imp of out.imports) {
      if (imp.external && !imp.path.startsWith("node:")) {
        throw new Error(`Bundled bootstrap.mjs has non-builtin external import: ${imp.path}`);
      }
    }
  }
  const file = built.outputFiles[0];
  if (!file || file.contents.byteLength === 0) throw new Error("esbuild produced empty bootstrap");
  return Buffer.from(file.contents);
}

/** Builds a reproducible Linux x64 runtime plugin archive, content-addressed blob, and runtime.json. */
export async function packRuntimePlugin({ nodeDir, version, outDir }) {
  const absNode = path.resolve(nodeDir);
  const absOut = path.resolve(outDir);
  if (typeof version !== "string" || !SEMVER_RE.test(version)) {
    throw new Error(`Invalid VERSION "${version}": expected exact semver without leading "v".`);
  }

  const nodeBin = path.join(absNode, "bin", "node");
  const sources = [
    { rel: "package/bin/node", abs: nodeBin, exec: true },
    { rel: "package/NODE-LICENSE", abs: path.join(absNode, "LICENSE"), exec: false },
    { rel: "package/LICENSE", abs: path.join(REPO_ROOT, "LICENSE"), exec: false },
  ];
  for (const { rel, abs } of [
    ...sources,
    { rel: BOOTSTRAP_REL, abs: path.join(REPO_ROOT, BOOTSTRAP_REL) },
  ]) {
    const st = await fsp.stat(abs).catch(() => null);
    if (!st?.isFile() || st.size === 0) throw new Error(`Missing or empty ${rel} source: ${abs}`);
  }

  const probe = execFileSync(
    nodeBin,
    ["-p", "JSON.stringify([process.platform, process.arch, process.versions.node])"],
    { env: {}, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 10_000 },
  ).trim();
  const [platform, arch, nodeVersion] = JSON.parse(probe);
  const major = Number(String(nodeVersion).split(".")[0]);
  if (platform !== "linux" || arch !== "x64" || !Number.isInteger(major) || major < 24) {
    throw new Error(
      `Expected Linux x64 Node >= 24 at ${nodeBin}, got ${platform}/${arch} v${nodeVersion}`,
    );
  }

  const bootstrapBytes = bundleBootstrap();
  const stage = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-runtime-pkg-"));
  let tgzBytes;
  try {
    const bootstrapPath = path.join(stage, "bootstrap.mjs");
    const pkgJsonPath = path.join(stage, "package.json");
    const pkgJson = {
      name: PACKAGE_NAME,
      version,
      description: "Node.js linux-x64 runtime bootstrap plugin for PenguinHarness.",
      type: "module",
      license: "Apache-2.0",
      repository: "https://github.com/Prism-Shadow/penguin-harness",
      os: ["linux"],
      cpu: ["x64"],
      exports: { ".": "./bootstrap.mjs" },
      files: ["LICENSE", "NODE-LICENSE", "bin/node", "bootstrap.mjs"],
      penguin: {
        kind: "runtime",
        runtime: "node",
        entry: "./bootstrap.mjs",
        os: ["linux"],
        arch: ["x64"],
      },
    };
    await fsp.writeFile(bootstrapPath, bootstrapBytes);
    await fsp.writeFile(pkgJsonPath, `${JSON.stringify(pkgJson, null, 2)}\n`, "utf8");
    tgzBytes = await packArchive([
      ...sources,
      { rel: "package/bootstrap.mjs", abs: bootstrapPath, exec: false },
      { rel: "package/package.json", abs: pkgJsonPath, exec: false },
    ]);
  } finally {
    await fsp.rm(stage, { recursive: true, force: true });
  }

  const digest = createHash("sha512").update(tgzBytes).digest();
  const integrity = `sha512-${digest.toString("base64")}`;
  const blobKey = digest.toString("base64url");
  const tgzName = `${PACKAGE_NAME.slice(1).replace("/", "-")}-${version}.tgz`;
  const runtimeJson = Buffer.from(
    `${JSON.stringify({ name: PACKAGE_NAME, version, integrity }, null, 2)}\n`,
  );
  const blobDir = path.join(absOut, "blob", "v1");
  const targets = [
    [path.join(blobDir, `sha512:${blobKey}`), tgzBytes],
    [path.join(absOut, tgzName), tgzBytes],
    [path.join(absOut, "runtime.json"), runtimeJson],
  ];
  const toWrite = [];
  for (const [file, expected] of targets) {
    const existing = await readIfExists(file);
    if (existing === null) {
      toWrite.push([file, expected]);
    } else if (!existing.equals(expected)) {
      throw new Error(`Refusing to overwrite conflicting release: ${file}`);
    }
  }
  if (toWrite.length > 0) {
    await fsp.mkdir(blobDir, { recursive: true });
    for (const [file, data] of toWrite) await writeAtomic(file, data);
  }
  return { name: PACKAGE_NAME, version, integrity, blobKey, tgzName, outDir: absOut };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (args.length !== 3 || args.some((a) => !a || a === "-h" || a === "--help")) {
      throw new Error("Usage: node scripts/pack-runtime-plugin.mjs NODE_DIR VERSION OUT_DIR");
    }
    const r = await packRuntimePlugin({ nodeDir: args[0], version: args[1], outDir: args[2] });
    console.log(`${r.name}@${r.version}: ${r.tgzName} ${r.integrity} blob/v1/sha512:${r.blobKey}`);
  } catch (err) {
    console.error(`error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
