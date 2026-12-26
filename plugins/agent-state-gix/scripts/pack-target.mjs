#!/usr/bin/env node
/**
 * Stages (and optionally packs) one PRFC-0027 pure-native backing package for
 * `@penguinharness/agent-state-gix`, containing only `package.json`, `index.node`, and `LICENSE`.
 *
 * Usage:
 *   node scripts/pack-target.mjs --target <triple> [--binary <path>] --out <dir> [--pack]
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const TARGET_SPECS = {
  "x86_64-unknown-linux-gnu": {
    name: "@penguinharness/agent-state-gix-linux-x64-gnu",
    os: ["linux"],
    cpu: ["x64"],
    libc: ["glibc"],
  },
  "aarch64-unknown-linux-gnu": {
    name: "@penguinharness/agent-state-gix-linux-arm64-gnu",
    os: ["linux"],
    cpu: ["arm64"],
    libc: ["glibc"],
  },
  "x86_64-unknown-linux-musl": {
    name: "@penguinharness/agent-state-gix-linux-x64-musl",
    os: ["linux"],
    cpu: ["x64"],
    libc: ["musl"],
  },
  "aarch64-unknown-linux-musl": {
    name: "@penguinharness/agent-state-gix-linux-arm64-musl",
    os: ["linux"],
    cpu: ["arm64"],
    libc: ["musl"],
  },
  "aarch64-apple-darwin": {
    name: "@penguinharness/agent-state-gix-darwin-arm64",
    os: ["darwin"],
    cpu: ["arm64"],
  },
  "x86_64-apple-darwin": {
    name: "@penguinharness/agent-state-gix-darwin-x64",
    os: ["darwin"],
    cpu: ["x64"],
  },
  "x86_64-pc-windows-msvc": {
    name: "@penguinharness/agent-state-gix-win32-x64-msvc",
    os: ["win32"],
    cpu: ["x64"],
  },
  "aarch64-pc-windows-msvc": {
    name: "@penguinharness/agent-state-gix-win32-arm64-msvc",
    os: ["win32"],
    cpu: ["arm64"],
  },
};

/** Reads the single-source-of-truth native crate version from `native/Cargo.toml`. */
export function readNativeCrateVersion() {
  const toml = fs.readFileSync(path.join(root, "native", "Cargo.toml"), "utf8");
  const match = /^version\s*=\s*"([^"]+)"/m.exec(toml);
  if (!match) {
    throw new Error("Could not find package version in native/Cargo.toml");
  }
  return match[1];
}

/** Stages one target backing package into `<outDir>/<pkg-name>/` and optionally runs `npm pack`. */
export function stageTargetPackage({ target, binaryPath, outDir, pack = false, version }) {
  const spec = TARGET_SPECS[target];
  if (!spec) {
    throw new Error(
      `Unsupported target '${target}'. Supported: ${Object.keys(TARGET_SPECS).join(", ")}`,
    );
  }
  if (!fs.existsSync(binaryPath)) {
    throw new Error(`Native binary not found at ${binaryPath}`);
  }
  const facadePkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const pkgVersion = version ?? readNativeCrateVersion();
  const ifacesPath = path.join(root, "ifaces.json");
  if (!version && fs.existsSync(ifacesPath)) {
    const table = JSON.parse(fs.readFileSync(ifacesPath, "utf8"));
    const dep = (table.deps ?? []).find((d) => d.package === spec.name);
    if (dep && dep.version !== `=${pkgVersion}`) {
      throw new Error(
        `Version drift: native/Cargo.toml is ${pkgVersion} but ifaces.json pins ${spec.name} to ${dep.version}`,
      );
    }
  }
  const pkgDir = path.join(outDir, ...spec.name.split("/"));
  fs.rmSync(pkgDir, { recursive: true, force: true });
  fs.mkdirSync(pkgDir, { recursive: true });

  const manifest = {
    name: spec.name,
    version: pkgVersion,
    description: `Native gitoxide binding for @penguinharness/agent-state-gix (${target}).`,
    keywords: ["internal", `target:${target}`],
    license: facadePkg.license,
    author: facadePkg.author,
    repository: facadePkg.repository,
    os: spec.os,
    cpu: spec.cpu,
    ...(spec.libc ? { libc: spec.libc } : {}),
    main: "./index.node",
    files: ["index.node", "LICENSE"],
    publishConfig: { access: "public" },
  };
  fs.writeFileSync(path.join(pkgDir, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  fs.copyFileSync(binaryPath, path.join(pkgDir, "index.node"));
  const licenseSrc = path.join(root, "LICENSE");
  if (fs.existsSync(licenseSrc)) {
    fs.copyFileSync(licenseSrc, path.join(pkgDir, "LICENSE"));
  }

  let tarball = null;
  if (pack) {
    const res = spawnSync("npm", ["pack", "--json", "--pack-destination", outDir], {
      cwd: pkgDir,
      encoding: "utf8",
      shell: process.platform === "win32",
    });
    if (res.error) {
      throw new Error(`failed to execute npm pack for ${spec.name}: ${res.error.message}`);
    }
    if (res.status !== 0) {
      throw new Error(`npm pack failed for ${spec.name}: ${res.stderr || res.stdout}`);
    }
    let filename;
    try {
      const parsed = JSON.parse(res.stdout ?? "[]");
      filename = Array.isArray(parsed) ? parsed[0]?.filename : undefined;
    } catch {
      filename = (res.stdout ?? "").trim().split(/\r?\n/).pop();
    }
    if (!filename) throw new Error(`npm pack returned no tarball name for ${spec.name}`);
    tarball = path.join(outDir, filename);
  }
  return { name: spec.name, version: pkgVersion, dir: pkgDir, tarball };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      target: { type: "string" },
      out: { type: "string" },
      binary: { type: "string" },
      version: { type: "string" },
      pack: { type: "boolean", default: false },
    },
  });
  const target = values.target;
  const out = values.out;
  const binary = values.binary ?? path.join(root, "native", "index.node");
  const version = values.version;
  const pack = values.pack;
  if (!target || !out) {
    console.error(
      "Usage: node scripts/pack-target.mjs --target <triple> [--binary <path>] --out <dir> [--pack]",
    );
    process.exit(1);
  }
  const result = stageTargetPackage({
    target,
    binaryPath: path.resolve(binary),
    outDir: path.resolve(out),
    pack,
    version,
  });
  console.log(`[pack-target] ${result.name}@${result.version} -> ${result.tarball ?? result.dir}`);
}
