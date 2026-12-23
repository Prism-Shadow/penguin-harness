/** Discover, validate, and lay a carried harness store into a data root without re-encoding its artifacts. */
import { createHash } from "node:crypto";
import { constants, existsSync, readdirSync, lstatSync, readFileSync, type Stats } from "node:fs";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import zlib from "node:zlib";
import type { Manifest } from "@prismshadow/penguin-hmr/manifest";

export interface CarriedSource {
  repo: string;
  revision: string;
  channel: "shipped-image";
  image: string;
  libraryFiles?: string;
}

export type ValidationResult = { ok: true } | { ok: false; reason: string; missing?: true };

export type ActiveCarriedSelection =
  | { kind: "none" }
  | { kind: "existing"; manifest: Manifest }
  | { kind: "incomplete"; manifest?: Manifest }
  | { kind: "broken"; reason: string };

/** Thrown when a carried store or target storage path fails structural or symlink validation. */
export class CarriedStoreInvalidError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CarriedStoreInvalidError";
  }
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const errMsg = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** The store carried by npm, release tarballs and container program layouts. */
export function carriedStore(argv1: string | undefined = process.argv[1]): string | null {
  if (!argv1 || path.basename(path.dirname(argv1)) !== "dist") return null;
  const beside = path.join(path.dirname(argv1), "hmr");
  if (existsSync(path.join(beside, "harness.json"))) return beside;
  // The server publishes import-only exports. Resolve search roots rather than CJS-resolving it.
  const search =
    createRequire(path.resolve(argv1)).resolve.paths("@prismshadow/penguin-server") ?? [];
  for (const modules of search) {
    const dir = path.join(modules, "@prismshadow", "penguin-server", "dist", "hmr");
    if (existsSync(path.join(dir, "harness.json"))) return dir;
  }
  return null;
}

function isSafeStorePointer(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("store/") && isSafeRelativePath(value);
}

function isSafeRelativePath(rel: string): boolean {
  if (rel === "" || rel.startsWith("/") || rel.includes("\\") || rel.includes("\0")) return false;
  return rel.split("/").every((seg) => seg !== "" && seg !== "." && seg !== "..");
}

/**
 * Checks `baseDir` and each path segment for symlinks and expected file/dir kinds.
 * Missing segments are accepted unless `requireExist` is set.
 */
export async function assertNoSymlinkChain(
  baseDir: string,
  segments: readonly string[],
  leafKind?: "file" | "dir",
  options?: { requireExist?: boolean },
): Promise<ValidationResult> {
  let cur = path.resolve(baseDir);
  const walked: string[] = [];
  for (let i = -1; i < segments.length; i += 1) {
    if (i >= 0) {
      cur = path.join(cur, segments[i]!);
      walked.push(segments[i]!);
    }
    const label = walked.length > 0 ? walked.join("/") : cur;
    let st: Stats;
    try {
      st = await fs.lstat(cur);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        return options?.requireExist
          ? { ok: false, reason: `${label} is missing`, missing: true }
          : { ok: true };
      }
      return { ok: false, reason: `${label} could not be inspected: ${errMsg(err)}` };
    }
    if (st.isSymbolicLink()) {
      return { ok: false, reason: `linked Home storage path is not allowed: ${label}` };
    }
    const expectFile = i === segments.length - 1 && segments.length > 0 && leafKind === "file";
    if (expectFile ? !st.isFile() : !st.isDirectory()) {
      return {
        ok: false,
        reason: `${label} is not a ${expectFile ? "regular file" : "directory"}`,
      };
    }
  }
  return { ok: true };
}

async function assertNoSymlinkTree(
  dir: string,
  label: string,
  options?: { skipUnpackedAssets?: boolean },
): Promise<ValidationResult> {
  const stack: Array<{ abs: string; rel: string }> = [{ abs: path.resolve(dir), rel: label }];
  while (stack.length > 0) {
    const { abs, rel } = stack.pop()!;
    let st: Stats;
    try {
      st = await fs.lstat(abs);
    } catch (err) {
      return { ok: false, reason: `${rel} could not be inspected: ${errMsg(err)}` };
    }
    if (st.isSymbolicLink()) return { ok: false, reason: `linked path is not allowed: ${rel}` };
    if (st.isDirectory()) {
      // Unpacked asset archives (`.unpacked/`) may contain package `.bin` symlinks; `.unpacked` itself was checked above.
      if (options?.skipUnpackedAssets && path.basename(abs) === ".unpacked") continue;
      let entries: string[];
      try {
        entries = await fs.readdir(abs);
      } catch (err) {
        return { ok: false, reason: `${rel} could not be listed: ${errMsg(err)}` };
      }
      for (const name of entries) stack.push({ abs: path.join(abs, name), rel: `${rel}/${name}` });
    } else if (!st.isFile()) {
      return { ok: false, reason: `unsupported file type in carried store: ${rel}` };
    }
  }
  return { ok: true };
}

async function validateWebArchive(file: string, pointer: string): Promise<ValidationResult> {
  try {
    const parsed = JSON.parse(zlib.gunzipSync(await fs.readFile(file)).toString("utf8")) as unknown;
    if (!isObj(parsed) || !isObj(parsed.files)) {
      return { ok: false, reason: `web.manifest has invalid structure: ${pointer}` };
    }
    if (typeof parsed.files["index.html"] !== "string") {
      return { ok: false, reason: `web.manifest has no index.html: ${pointer}` };
    }
    for (const [rel, content] of Object.entries(parsed.files)) {
      if (!isSafeRelativePath(rel) || typeof content !== "string") {
        return { ok: false, reason: `web.manifest has invalid entry (${rel}): ${pointer}` };
      }
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: `web.manifest is invalid (${pointer}): ${errMsg(err)}` };
  }
}

/** Canonical selection validator for active Homes (`<root>/hmr`) and staged carried-store directories. */
export async function validateCarriedSelection(
  hmrDir: string,
  manifest: unknown,
  options?: { checkWebArchive?: boolean },
): Promise<ValidationResult> {
  if (!isObj(manifest)) return { ok: false, reason: "harness.json must be a JSON object" };
  const m = manifest as Manifest;
  const checks: Array<[string, unknown, "file" | "dir"]> = [
    ["platform.bundle", m.platform?.bundle, "file"],
    ["cli.bundle", m.cli?.bundle, "file"],
    ["web.manifest", m.web?.manifest, "file"],
  ];
  if (m.assets !== undefined) {
    checks.push(["assets.dir", isObj(m.assets) ? m.assets.dir : undefined, "dir"]);
  }
  if (isObj(manifest.source) && typeof manifest.source.libraryFiles === "string") {
    const dir = m.assets?.dir;
    checks.push([
      "library files",
      typeof dir === "string" ? dir + "/plugins/app-plugins/package.json" : undefined,
      "file",
    ]);
  }
  let result: ValidationResult = { ok: true };
  for (const [field, value, kind] of checks) {
    if (value === undefined) {
      result = { ok: false, reason: `missing ${field} pointer in harness.json`, missing: true };
      continue;
    }
    if (!isSafeStorePointer(value)) {
      return { ok: false, reason: `invalid ${field} pointer in harness.json` };
    }
    const parts = value.split("/");
    const check = await assertNoSymlinkChain(hmrDir, parts, kind, { requireExist: true });
    if (!check.ok) {
      // A missing file is repairable, but it must not hide a later unsafe pointer.
      if (!check.missing) return check;
      result = check;
      continue;
    }
    if (options?.checkWebArchive && field === "web.manifest") {
      const webCheck = await validateWebArchive(path.join(hmrDir, ...parts), value);
      if (!webCheck.ok) return webCheck;
    }
  }
  return result;
}

/** Missing files can be repaired. Unsafe paths must never reach the HMR loader. */
export async function inspectCarriedSelection(
  dataRoot: string,
  options?: { checkCarriedDir?: boolean; checkWebArchive?: boolean },
): Promise<ActiveCarriedSelection> {
  const normalizedRoot = path.resolve(dataRoot);
  const chains: Array<readonly [readonly string[], "file" | "dir"]> = [
    [["hmr", "harness.json"], "file"],
    ...(options?.checkCarriedDir ? ([[["hmr", "store", "carried"], "dir"]] as const) : []),
  ];
  for (const [chain, leafKind] of chains) {
    const check = await assertNoSymlinkChain(normalizedRoot, chain, leafKind);
    if (!check.ok) return { kind: "broken", reason: check.reason };
  }
  const hmrDir = path.join(normalizedRoot, "hmr");
  let parsed: unknown;
  try {
    parsed = JSON.parse(await fs.readFile(path.join(hmrDir, "harness.json"), "utf8"));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { kind: "none" };
    // HMR reports read/parse failures. An unreadable record is not permission to replace it.
    return { kind: "incomplete" };
  }
  if (!isObj(parsed)) return { kind: "incomplete" };
  // A damaged record may still hold the only installation receipt.
  if (Object.keys(parsed).length === 0) return { kind: "none" };
  const valid = await validateCarriedSelection(hmrDir, parsed, options);
  const manifest = parsed as Manifest;
  if (valid.ok) return { kind: "existing", manifest };
  if (valid.missing) return { kind: "incomplete", manifest };
  return { kind: "broken", reason: valid.reason };
}

export const SERVER_APP_PLUGINS = "node_modules/@prismshadow/penguin-server/dist/app-plugins";

/** Deterministic digest over staged regular library files (excluding node_modules and *.tmp). */
export function appPluginFilesDigest(rootDir: string): string {
  const hash = createHash("sha256");
  const walk = (absDir: string, relPrefix: string): void => {
    for (const name of readdirSync(absDir).sort()) {
      if (name === "node_modules" || name.endsWith(".tmp")) continue;
      const abs = path.join(absDir, name);
      const rel = relPrefix ? `${relPrefix}/${name}` : name;
      const st = lstatSync(abs);
      if (st.isSymbolicLink()) {
        throw new CarriedStoreInvalidError(`linked path is not allowed in staged library: ${rel}`);
      }
      if (st.isDirectory()) {
        walk(abs, rel);
      } else if (st.isFile()) {
        const fileDigest = createHash("sha256").update(readFileSync(abs)).digest("hex");
        hash
          .update(rel)
          .update("\0")
          .update((st.mode & 0o111) !== 0 ? "1" : "0")
          .update("\0")
          .update(fileDigest)
          .update("\0");
      } else {
        throw new CarriedStoreInvalidError(`unsupported file type in staged library: ${rel}`);
      }
    }
  };
  walk(rootDir, "");
  return hash.digest("hex");
}

// A release and an npm install carry the same flat package beside different dist/ roots.
async function packagedPlugins(dir: string) {
  const exclude = new Set<string>();
  if (path.basename(dir) !== "hmr" || path.basename(path.dirname(dir)) !== "dist") {
    return { libraries: null, exclude };
  }
  const root = path.resolve(dir, "../..");
  async function container(rel: string) {
    const parts = [...rel.split("/"), "package.json"];
    const check = await assertNoSymlinkChain(root, parts, "file", { requireExist: true });
    if (check.ok) return path.join(root, rel);
    if (check.missing) return null;
    throw new CarriedStoreInvalidError(check.reason);
  }

  const libraries = (await container(SERVER_APP_PLUGINS)) ?? (await container("dist/app-plugins"));
  if (libraries) {
    exclude.add("archives/app-plugins.tgz");
    exclude.add("plugins/app-plugins");
  }
  const prefix = await container("plugins");
  if (prefix) {
    const pkg = JSON.parse(await fs.readFile(path.join(prefix, "package.json"), "utf8"));
    for (const name of Object.keys(pkg.dependencies ?? {}).sort()) {
      if (
        name.includes(":") ||
        !isSafeRelativePath(name) ||
        !(await container(`plugins/node_modules/${name}`))
      )
        continue;
      // Never restore the build's bundled copy over a package installed by the release.
      exclude.add(`archives/plugins.${name.replace(/^@/, "").replace("/", "__")}.tgz`);
      exclude.add(`plugins/node_modules/${name}`);
    }
  }
  return { libraries, exclude };
}

export async function readCarriedStore(dir: string) {
  const text = await fs.readFile(path.join(path.resolve(dir), "harness.json"), "utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new CarriedStoreInvalidError(
      `carried store harness.json is not readable JSON: ${errMsg(err)}`,
    );
  }
  if (!isObj(parsed)) {
    throw new CarriedStoreInvalidError("carried store harness.json must be a JSON object");
  }
  const manifest = parsed as Manifest;
  const { libraries, exclude } = await packagedPlugins(path.resolve(dir));
  const hash = createHash("sha256").update(text);
  // A pin describes the published archive, not necessarily the files present during repair.
  const libraryFiles = libraries && appPluginFilesDigest(libraries);
  if (libraryFiles) hash.update("\0libraries\0").update(libraryFiles);
  for (const name of exclude) hash.update("\0").update(name);
  const image = hash.digest("hex").slice(0, 16);
  return {
    text,
    libraries,
    exclude,
    manifest,
    source: {
      repo: manifest.source?.repo ?? "",
      revision: manifest.source?.revision ?? "",
      channel: "shipped-image" as const,
      image,
      ...(libraryFiles && { libraryFiles }),
    },
  };
}

/**
 * Copy into staging, validate staged contents (no symlinks, valid pointers, readable web archive),
 * move immutable content into place (repairing non-symlink damage on `EEXIST`, failing closed on
 * symlinks), then atomically commit `harness.json` unless repairing the same selection.
 */
export async function layCarriedStore(
  dir: string,
  target: string,
  options?: { activation?: string; dryRun?: boolean; repair?: Manifest },
): Promise<CarriedSource> {
  const resolvedDir = path.resolve(dir);
  const resolvedTarget = path.resolve(target);

  for (const [seg, kind] of [
    ["harness.json", "file"],
    ["store", "dir"],
  ] as const) {
    const check = await assertNoSymlinkChain(resolvedDir, [seg], kind, { requireExist: true });
    if (!check.ok) throw new CarriedStoreInvalidError(check.reason);
  }

  const { manifest, source, libraries, exclude } = await readCarriedStore(resolvedDir);
  const content = `store/carried/${source.image}`;
  const pointer = (value: unknown, field: string): string => {
    if (!isSafeStorePointer(value)) {
      throw new CarriedStoreInvalidError(
        `invalid carried store pointer (${field}): ${String(value)}`,
      );
    }
    return `${content}/${value.slice("store/".length)}`;
  };
  if (manifest.assets !== undefined && !isObj(manifest.assets)) {
    throw new CarriedStoreInvalidError("invalid assets.dir pointer in harness.json");
  }
  const assets = manifest.assets ?? (libraries ? { dir: "store/assets/app-plugins" } : undefined);
  const stamped: Manifest & { source: CarriedSource } = {
    ...manifest,
    platform: {
      ...manifest.platform,
      bundle: pointer(manifest.platform?.bundle, "platform.bundle"),
    },
    cli: { ...manifest.cli, bundle: pointer(manifest.cli?.bundle, "cli.bundle") },
    web: { ...manifest.web, manifest: pointer(manifest.web?.manifest, "web.manifest") },
    ...(assets && { assets: { ...assets, dir: pointer(assets.dir, "assets.dir") } }),
    source: { ...manifest.source, ...source },
  };
  if (options?.repair) {
    const selected = options.repair.source as CarriedSource | undefined;
    if (
      selected?.channel !== "shipped-image" ||
      selected.image !== source.image ||
      !isDeepStrictEqual(carriedStorePointers(options.repair), carriedStorePointers(stamped))
    ) {
      throw new Error("The installed image does not match the incomplete selection");
    }
  }
  if (options?.activation) {
    stamped.installActivation = { image: source.image, id: options.activation };
  } else {
    delete stamped.installActivation;
  }

  const targetParent = path.dirname(resolvedTarget);
  const targetName = path.basename(resolvedTarget);
  for (const [chain, leafKind] of [
    [[targetName, "harness.json"], "file"],
    [[targetName, "store", "carried", source.image], "dir"],
  ] as const) {
    const check = await assertNoSymlinkChain(targetParent, chain, leafKind);
    if (!check.ok) throw new CarriedStoreInvalidError(check.reason);
  }

  if (options?.dryRun) {
    if (libraries) {
      const check = await assertNoSymlinkTree(libraries, "app-plugins");
      if (!check.ok) throw new CarriedStoreInvalidError(check.reason);
    }
    const srcTree = await assertNoSymlinkTree(resolvedDir, "carried-store");
    if (!srcTree.ok) throw new CarriedStoreInvalidError(srcTree.reason);
    const srcValid = await validateCarriedSelection(resolvedDir, manifest, {
      checkWebArchive: true,
    });
    if (!srcValid.ok) throw new CarriedStoreInvalidError(srcValid.reason);
    return source;
  }

  await fs.mkdir(targetParent, { recursive: true });
  const staging = await fs.mkdtemp(path.join(targetParent, `.carried-${source.image}-`));
  try {
    const skip = new Set(
      [...exclude].map((name) => path.join(resolvedDir, assets?.dir ?? "", name)),
    );
    const copy = { recursive: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE };
    await fs.cp(path.join(resolvedDir, "store"), path.join(staging, "store"), {
      ...copy,
      filter: (file) => !skip.has(file),
    });
    const copiedTree = await assertNoSymlinkTree(path.join(staging, "store"), "store");
    if (!copiedTree.ok) throw new CarriedStoreInvalidError(copiedTree.reason);

    const stagedValid = await validateCarriedSelection(staging, manifest, {
      checkWebArchive: true,
    });
    if (!stagedValid.ok) throw new CarriedStoreInvalidError(stagedValid.reason);

    // The Home owns these files even after a different installer opens it. No tar round trip.
    if (libraries && assets) {
      const dest = path.join(staging, assets.dir, "plugins/app-plugins");
      await fs.cp(libraries, dest, {
        ...copy,
        filter: (file) => {
          const name = path.basename(file);
          return name !== "node_modules" && !name.endsWith(".tmp");
        },
      });
      const check = await assertNoSymlinkTree(dest, "app-plugins");
      if (!check.ok) throw new CarriedStoreInvalidError(check.reason);
    }
    await fs.writeFile(path.join(staging, "harness.json"), JSON.stringify(stamped, null, 2), {
      flush: true,
    });
    await fs.mkdir(path.join(resolvedTarget, "store", "carried"), { recursive: true });
    const destination = path.join(resolvedTarget, ...content.split("/"));
    try {
      await fs.rename(path.join(staging, "store"), destination);
    } catch (err) {
      // EPERM is what Windows reports for a directory rename onto an existing one;
      // EEXIST/ENOTEMPTY is the POSIX answer. Both mean "already there".
      if (!["EEXIST", "ENOTEMPTY", "EPERM"].includes((err as NodeJS.ErrnoException).code ?? "")) {
        throw err;
      }
      const destStat = await fs.lstat(destination);
      if (destStat.isSymbolicLink() || !destStat.isDirectory()) {
        throw new CarriedStoreInvalidError(`target carried store path is invalid: ${destination}`);
      }
      const destTree = await assertNoSymlinkTree(destination, content, {
        skipUnpackedAssets: true,
      });
      if (!destTree.ok) throw new CarriedStoreInvalidError(destTree.reason);
      const destValid = await validateCarriedSelection(resolvedTarget, stamped, {
        checkWebArchive: true,
      });
      // Only re-check all installed bytes on a same-image collision, never on ordinary boot.
      if (
        !destValid.ok ||
        (source.libraryFiles &&
          stamped.assets &&
          appPluginFilesDigest(
            path.join(resolvedTarget, stamped.assets.dir, "plugins/app-plugins"),
          ) !== source.libraryFiles)
      ) {
        const replaced = path.join(staging, "replaced");
        await fs.rename(destination, replaced);
        try {
          await fs.rename(path.join(staging, "store"), destination);
        } catch (swapErr) {
          await fs.rename(replaced, destination).catch(() => {});
          throw swapErr;
        }
      }
    }

    // Repair only the files. The original selection, including its activation receipt, stays put.
    if (options?.repair) return source;
    const harnessChain = await assertNoSymlinkChain(resolvedTarget, ["harness.json"], "file");
    if (!harnessChain.ok) throw new CarriedStoreInvalidError(harnessChain.reason);

    await fs.rename(path.join(staging, "harness.json"), path.join(resolvedTarget, "harness.json"));
    return source;
  } finally {
    await fs.rm(staging, { recursive: true, force: true }).catch(() => {});
  }
}

/** The pointers this manifest names, store-relative (the `store/` prefix kept). */
export function carriedStorePointers(manifest: Manifest): string[] {
  return [
    ...(manifest.platform?.bundle ? [manifest.platform.bundle] : []),
    ...(manifest.cli?.bundle ? [manifest.cli.bundle] : []),
    ...(manifest.web?.manifest ? [manifest.web.manifest] : []),
    ...(manifest.assets?.dir ? [manifest.assets.dir] : []),
  ];
}
