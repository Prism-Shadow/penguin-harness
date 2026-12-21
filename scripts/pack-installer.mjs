#!/usr/bin/env node
/** Bundle scripts/runtime/installer.ts into installer.mjs and emit a SHA-512-pinned install.sh pair. */
import { createHash } from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { parseManifest } from "../library/bootstrap/src/manifest.ts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const POSIX_TARGET_RE = /^(?:linux|darwin)-(?:x64|arm64)$/;
const SHA512_TOKEN = 'PINNED_INSTALLER_SHA512="__PENGUIN_INSTALLER_SHA512__"';
const URL_TOKEN = 'PINNED_INSTALLER_URL="__PENGUIN_INSTALLER_URL__"';
const TARGET_TOKEN = 'PINNED_TARGET="__PENGUIN_TARGET__"';
const RUNTIME_VERSION_TOKEN = 'PINNED_RUNTIME_VERSION="__PENGUIN_RUNTIME_VERSION__"';
const RUNTIME_INTEGRITY_TOKEN = 'PINNED_RUNTIME_INTEGRITY="__PENGUIN_RUNTIME_INTEGRITY__"';

async function writeAtomic(filePath, bytes, mode) {
  const tmp = `${filePath}.${process.pid}.tmp`;
  try {
    await fsp.writeFile(tmp, bytes, { mode });
    await fsp.chmod(tmp, mode);
    await fsp.rename(tmp, filePath);
  } catch (err) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
}

function validateHttpsUrl(url) {
  if (url === undefined || url === null || url === "") return "";
  if (typeof url !== "string" || !url.startsWith("https://") || /[^\x21-\x7e]|["'\\`$]/.test(url)) {
    throw new Error("Invalid installerUrl: expected a shell-safe absolute HTTPS URL");
  }
  const rawAuth = url.slice(8).split(/[/?#]/, 1)[0];
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    parsed = null;
  }
  if (
    !rawAuth ||
    rawAuth.includes("@") ||
    !parsed ||
    parsed.protocol !== "https:" ||
    !parsed.hostname ||
    parsed.username ||
    parsed.password
  ) {
    throw new Error(
      "Invalid installerUrl: expected an HTTPS URL with a non-empty host and no credentials",
    );
  }
  return url;
}

function stampOnce(src, token, value) {
  const i = src.indexOf(token);
  if (i === -1 || src.indexOf(token, i + token.length) !== -1)
    throw new Error(`Missing or duplicate placeholder: ${token}`);
  return src.slice(0, i) + value + src.slice(i + token.length);
}

/** Bundles scripts/runtime/installer.ts into installer.mjs and stamps installer + runtime pins into install.sh. */
export async function packInstaller({ outDir, manifestPath, installerUrl } = {}) {
  if (typeof outDir !== "string" || !outDir) throw new Error("outDir must be a non-empty path");
  if (typeof manifestPath !== "string" || !manifestPath) {
    throw new Error("manifestPath must be a non-empty path to manifest.json");
  }
  const manifest = parseManifest(await fsp.readFile(path.resolve(manifestPath)));
  if (!POSIX_TARGET_RE.test(manifest.target)) {
    throw new Error(`Unsupported POSIX installer target: ${manifest.target}`);
  }
  const pinnedUrl = validateHttpsUrl(installerUrl);
  const absOut = path.resolve(outDir);
  const installShAbs = path.join(REPO_ROOT, "install.sh");
  if (path.resolve(absOut, "install.sh") === installShAbs)
    throw new Error("outDir must not overwrite install.sh template");

  const built = esbuild.buildSync({
    entryPoints: ["scripts/runtime/installer.ts"],
    outfile: "installer.mjs",
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node24",
    absWorkingDir: REPO_ROOT,
    minifyWhitespace: true,
    metafile: true,
    write: false,
  });
  const badExt = Object.values(built.metafile.outputs)
    .flatMap((o) => o.imports)
    .find((i) => i.external && !i.path.startsWith("node:"));
  if (badExt)
    throw new Error(`Bundled installer.mjs has non-builtin external import: ${badExt.path}`);
  const file = built.outputFiles[0];
  if (!file || file.contents.byteLength === 0) throw new Error("esbuild produced empty installer");

  const installerBytes = Buffer.from(file.contents);
  const sha512Hex = createHash("sha512").update(installerBytes).digest("hex");
  let script = await fsp.readFile(installShAbs, "utf8");
  script = stampOnce(script, SHA512_TOKEN, `PINNED_INSTALLER_SHA512="${sha512Hex}"`);
  script = stampOnce(script, URL_TOKEN, `PINNED_INSTALLER_URL="${pinnedUrl}"`);
  script = stampOnce(script, TARGET_TOKEN, `PINNED_TARGET="${manifest.target}"`);
  script = stampOnce(
    script,
    RUNTIME_VERSION_TOKEN,
    `PINNED_RUNTIME_VERSION="${manifest.runtime.version}"`,
  );
  script = stampOnce(
    script,
    RUNTIME_INTEGRITY_TOKEN,
    `PINNED_RUNTIME_INTEGRITY="${manifest.runtime.integrity}"`,
  );

  await fsp.mkdir(absOut, { recursive: true });
  const installerPath = path.join(absOut, "installer.mjs");
  const scriptPath = path.join(absOut, "install.sh");
  await writeAtomic(installerPath, installerBytes, 0o644);
  await writeAtomic(scriptPath, Buffer.from(script, "utf8"), 0o755);
  return { installerPath, scriptPath };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [outDir, manifestPath, installerUrl, ...extra] = process.argv.slice(2);
  if (
    !outDir ||
    outDir.startsWith("-") ||
    !manifestPath ||
    manifestPath.startsWith("-") ||
    extra.length > 0
  ) {
    console.error(
      "Usage: node scripts/pack-installer.mjs OUT_DIR MANIFEST_JSON [HTTPS_INSTALLER_URL]",
    );
    process.exit(1);
  }
  packInstaller({ outDir, manifestPath, installerUrl }).then(
    (r) => console.log(`${r.scriptPath} ${r.installerPath}`),
    (err) => {
      console.error(`error: ${err?.message ?? err}`);
      process.exit(1);
    },
  );
}
