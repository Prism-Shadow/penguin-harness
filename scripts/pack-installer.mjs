#!/usr/bin/env node
/** Bundle library/machine/src/manifest-install/bootstrap.ts into minimal installer.mjs and stamp SHA-512 pins into install.sh. */
import { createHash } from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { atomicWriteFile } from "../packages/core/src/internal/atomic-write.ts";
import { parseManifest } from "../library/machine/src/manifest-install/manifest.ts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const POSIX_TARGET_RE = /^(?:linux|darwin)-(?:x64|arm64)$/;

function installerUrlPin(url) {
  if (!url) return "";
  if (typeof url !== "string" || !/^https:\/\/[^@/?#]+(?:[/?#]|$)/.test(url) || /[^\x21-\x7e]|["'\\`$]/.test(url) || !URL.canParse(url)) {
    throw new Error("installerUrl must be a shell-safe HTTPS URL without credentials");
  }
  return url;
}

function stampOnce(src, name, value) {
  const token = `PINNED_${name}="__PENGUIN_${name}__"`;
  const parts = src.split(token);
  if (parts.length !== 2) throw new Error(`Missing or duplicate placeholder: ${token}`);
  return parts.join(`PINNED_${name}="${value}"`);
}

export async function packInstaller({ outDir, manifestPath, installerUrl } = {}) {
  if (!outDir || !manifestPath) throw new Error("outDir and manifestPath are required");
  const manifest = parseManifest(await fsp.readFile(path.resolve(manifestPath)));
  if (!POSIX_TARGET_RE.test(manifest.target)) throw new Error(`Unsupported POSIX target: ${manifest.target}`);
  const absOut = path.resolve(outDir);
  const installShAbs = path.join(REPO_ROOT, "install.sh");
  if (path.resolve(absOut, "install.sh") === installShAbs) throw new Error("outDir must not overwrite install.sh");

  const built = esbuild.buildSync({
    entryPoints: ["library/machine/src/manifest-install/bootstrap.ts"],
    outfile: "installer.mjs",
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node24",
    absWorkingDir: REPO_ROOT,
    tsconfig: "tsconfig.ifaces.json",
    minifyWhitespace: true,
    metafile: true,
    write: false,
  });
  const badExt = Object.values(built.metafile.outputs)
    .flatMap((o) => o.imports)
    .find((i) => i.external && !i.path.startsWith("node:"));
  if (badExt) throw new Error(`installer.mjs has non-builtin external import: ${badExt.path}`);
  const forbidden = Object.keys(built.metafile.inputs).find((p) =>
    /(?:onboarding-bundle|carried-store|library\/workbench|packages\/hmr)/.test(p),
  );
  if (forbidden) throw new Error(`installer.mjs pulled forbidden input: ${forbidden}`);

  const installerBytes = Buffer.from(built.outputFiles[0].contents);
  const { runtime } = manifest;
  const pins = {
    INSTALLER_SHA512: createHash("sha512").update(installerBytes).digest("hex"),
    INSTALLER_URL: installerUrlPin(installerUrl),
    TARGET: manifest.target,
    RUNTIME_VERSION: runtime.version,
    RUNTIME_INTEGRITY: runtime.integrity,
    RUNTIME_BLOB_KEY: runtime.blobKey,
    RUNTIME_SHA512: Buffer.from(runtime.blobKey, "base64url").toString("hex"),
  };
  let script = await fsp.readFile(installShAbs, "utf8");
  for (const [name, value] of Object.entries(pins)) script = stampOnce(script, name, value);

  await fsp.mkdir(absOut, { recursive: true });
  const installerPath = path.join(absOut, "installer.mjs");
  const scriptPath = path.join(absOut, "install.sh");
  await atomicWriteFile(installerPath, installerBytes, { mode: 0o644 });
  await atomicWriteFile(scriptPath, script, { mode: 0o755 });
  return { installerPath, scriptPath };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [outDir, manifestPath, installerUrl, ...extra] = process.argv.slice(2);
  if (!outDir || !manifestPath || outDir.startsWith("-") || manifestPath.startsWith("-") || extra.length) {
    console.error("Usage: node scripts/pack-installer.mjs OUT_DIR MANIFEST_JSON [HTTPS_INSTALLER_URL]");
    process.exit(1);
  }
  const { scriptPath, installerPath } = await packInstaller({ outDir, manifestPath, installerUrl });
  console.log(scriptPath, installerPath);
}
