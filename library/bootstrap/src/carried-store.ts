/** Discover, validate, and lay a carried harness store into a data root without re-encoding its artifacts. */
import { createHash, type Hash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync, type Stats } from "node:fs";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import zlib from "node:zlib";
import * as tar from "tar";
import type { Manifest } from "@prismshadow/penguin-hmr/manifest";

export interface CarriedSource {
  repo: string;
  revision: string;
  channel: "shipped-image";
  image: string;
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

const APP_PLUGINS_ARCHIVE = "app-plugins.tgz";
const APP_PLUGINS_PREFIX = "plugins/app-plugins";
const SYNTH_ASSETS_DIR = "store/assets/app-plugins";

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const errMsg = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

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
  if (
    typeof value !== "string" ||
    !value.startsWith("store/") ||
    value.includes("\\") ||
    value.includes("\0")
  ) {
    return false;
  }
  const parts = value.slice("store/".length).split("/");
  return parts.length > 0 && parts.every((seg) => seg !== "" && seg !== "." && seg !== "..");
}

function isSafeWebRelPath(rel: string): boolean {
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
      if (!isSafeWebRelPath(rel) || typeof content !== "string") {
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
  const valid = await validateCarriedSelection(
    hmrDir,
    parsed,
    options?.checkWebArchive ? { checkWebArchive: true } : undefined,
  );
  const manifest = parsed as Manifest;
  if (valid.ok) return { kind: "existing", manifest };
  if (valid.missing) return { kind: "incomplete", manifest };
  return { kind: "broken", reason: valid.reason };
}

interface PairedAppPlugins {
  dir: string;
  rels: string[];
  mode: "archive" | "loose";
}

function lstatNonSymlink(target: string, kind: "dir" | "file", scope: string): Stats | null {
  const st = lstatSync(target, { throwIfNoEntry: false });
  if (st === undefined) return null;
  if (st.isSymbolicLink()) {
    throw new CarriedStoreInvalidError(`linked path is not allowed in ${scope}: ${target}`);
  }
  return (kind === "dir" ? st.isDirectory() : st.isFile()) ? st : null;
}

function checkAppPluginsDir(dir: string): string | null {
  if (!lstatNonSymlink(dir, "dir", "app-plugins")) return null;
  return lstatNonSymlink(path.join(dir, "package.json"), "file", "app-plugins") ? dir : null;
}

function isDistHmrDir(storeDir: string): boolean {
  return path.basename(storeDir) === "hmr" && path.basename(path.dirname(storeDir)) === "dist";
}

function appPluginsBesideStore(storeDir: string): string | null {
  if (!isDistHmrDir(storeDir)) return null;
  return (
    checkAppPluginsDir(
      path.resolve(
        storeDir,
        "..",
        "..",
        "node_modules",
        "@prismshadow",
        "penguin-server",
        "dist",
        "app-plugins",
      ),
    ) ?? checkAppPluginsDir(path.resolve(storeDir, "..", "app-plugins"))
  );
}

const pluginArchiveFilename = (pkgName: string): string =>
  `plugins.${pkgName.replace(/^@/, "").replace(/\//g, "__")}.tgz`;

/** Sorted package names installed in `<installDir>/lib/plugins/` beside `<installDir>/lib/dist/hmr`. */
function installedPluginsBesideStore(storeDir: string): string[] {
  if (!isDistHmrDir(storeDir)) return [];
  const pluginsDir = path.resolve(storeDir, "..", "..", "plugins");
  if (!lstatNonSymlink(pluginsDir, "dir", "plugins")) return [];
  const pkgPath = path.join(pluginsDir, "package.json");
  if (!lstatNonSymlink(pkgPath, "file", "plugins")) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(pkgPath, "utf8"));
  } catch {
    return [];
  }
  if (!isObj(parsed) || !isObj(parsed.dependencies)) return [];
  const nmDir = path.join(pluginsDir, "node_modules");
  const nmStat = lstatSync(nmDir, { throwIfNoEntry: false });
  if (!nmStat?.isDirectory() || nmStat.isSymbolicLink()) return [];
  const installed: string[] = [];
  for (const name of Object.keys(parsed.dependencies).sort(cmp)) {
    const segs = name.split("/");
    if (
      segs.length === 0 ||
      segs.length > 2 ||
      segs.some((s) => !s || s === "." || s === ".." || s.includes("\\"))
    ) {
      continue;
    }
    const st = lstatSync(path.join(nmDir, ...segs, "package.json"), { throwIfNoEntry: false });
    if (st?.isFile() && !st.isSymbolicLink()) installed.push(name);
  }
  return installed;
}

function listArchiveFiles(assetsDir: string): string[] {
  try {
    return readdirSync(path.join(assetsDir, "archives"))
      .filter((name) => name.endsWith(".tgz") && !name.startsWith("._"))
      .sort();
  } catch {
    return [];
  }
}

function collectAppPluginFiles(rootDir: string): string[] {
  const rels: string[] = [];
  const walk = (absDir: string, relPrefix: string): void => {
    for (const name of readdirSync(absDir).sort(cmp)) {
      if (name === "node_modules" || name.endsWith(".tmp")) continue;
      const abs = path.join(absDir, name);
      const rel = relPrefix ? `${relPrefix}/${name}` : name;
      const st = lstatSync(abs);
      if (st.isSymbolicLink()) {
        throw new CarriedStoreInvalidError(`linked path is not allowed in app-plugins: ${rel}`);
      }
      if (st.isDirectory()) walk(abs, rel);
      else if (st.isFile()) rels.push(rel);
      else throw new CarriedStoreInvalidError(`unsupported file type in app-plugins: ${rel}`);
    }
  };
  walk(rootDir, "");
  return rels;
}

/**
 * Resolves the installed/sibling `app-plugins/` paired with a carried store under `.../dist/hmr`.
 * Paired `app-plugins/` always takes precedence over embedded or loose copies inside the host store.
 */
function pairedAppPlugins(resolvedDir: string, manifest: Manifest): PairedAppPlugins | null {
  const dir = appPluginsBesideStore(resolvedDir);
  if (dir === null) return null;
  const rels = collectAppPluginFiles(dir);
  if (rels.length === 0) return null;
  const rawAssetsDir = isObj(manifest.assets) ? manifest.assets.dir : undefined;
  const assetsDir = isSafeStorePointer(rawAssetsDir)
    ? path.join(resolvedDir, ...rawAssetsDir.split("/"))
    : null;
  const mode = assetsDir !== null && listArchiveFiles(assetsDir).length === 0 ? "loose" : "archive";
  return { dir, rels, mode };
}

function hashAppPluginDir(hash: Hash, rootDir: string, rels: readonly string[]): void {
  for (const rel of rels) {
    const abs = path.join(rootDir, ...rel.split("/"));
    const st = lstatSync(abs);
    if (st.isSymbolicLink()) {
      throw new CarriedStoreInvalidError(`linked path is not allowed in app-plugins: ${rel}`);
    }
    if (!st.isFile()) {
      throw new CarriedStoreInvalidError(`unsupported file type in app-plugins: ${rel}`);
    }
    const fileDigest = createHash("sha256").update(readFileSync(abs)).digest("hex");
    hash
      .update(rel)
      .update("\0")
      .update((st.mode & 0o111) !== 0 ? "1" : "0")
      .update("\0")
      .update(fileDigest)
      .update("\0");
  }
}

/** Fingerprint the installed files, not the compressed npm archive. */
export function appPluginFilesDigest(dir: string): string {
  const hash = createHash("sha256");
  hashAppPluginDir(hash, dir, collectAppPluginFiles(dir));
  return hash.digest("hex");
}

function computeCarriedImageId(
  text: string,
  paired: PairedAppPlugins | null,
  installedPlugins: readonly string[],
): string {
  const hash = createHash("sha256").update(text);
  if (paired !== null) {
    hash.update("\0app-plugins\0").update(paired.mode).update("\0");
    hashAppPluginDir(hash, paired.dir, paired.rels);
  }
  if (installedPlugins.length > 0) {
    hash.update("\0installed-plugins\0");
    for (const name of installedPlugins) hash.update(name).update("\0");
  }
  return hash.digest("hex").slice(0, 16);
}

async function readCarriedStoreWithPaired(resolvedDir: string): Promise<{
  text: string;
  manifest: Manifest;
  source: CarriedSource;
  paired: PairedAppPlugins | null;
  installedPlugins: string[];
}> {
  const text = await fs.readFile(path.join(resolvedDir, "harness.json"), "utf8");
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
  const paired = pairedAppPlugins(resolvedDir, manifest);
  const installedPlugins = installedPluginsBesideStore(resolvedDir);
  const image = computeCarriedImageId(text, paired, installedPlugins);
  return {
    text,
    manifest,
    paired,
    installedPlugins,
    source: {
      repo: manifest.source?.repo ?? "",
      revision: manifest.source?.revision ?? "",
      channel: "shipped-image",
      image,
    },
  };
}

export async function readCarriedStore(dir: string): Promise<{
  text: string;
  manifest: Manifest;
  source: CarriedSource;
}> {
  const { text, manifest, source } = await readCarriedStoreWithPaired(path.resolve(dir));
  return { text, manifest, source };
}

/**
 * Copy into staging, materialize any paired `app-plugins/`, validate staged contents (no symlinks,
 * valid pointers, readable web archive), move immutable content into place (repairing non-symlink
 * damage on `EEXIST`, failing closed on symlinks), then atomically commit `harness.json` unless
 * repairing the same selection.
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

  const { manifest, source, paired, installedPlugins } =
    await readCarriedStoreWithPaired(resolvedDir);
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
  const stagedManifest: Manifest =
    manifest.assets === undefined && paired !== null
      ? { ...manifest, assets: { dir: SYNTH_ASSETS_DIR } }
      : manifest;
  const stamped: Manifest & { source: CarriedSource } = {
    ...manifest,
    platform: {
      ...manifest.platform,
      bundle: pointer(manifest.platform?.bundle, "platform.bundle"),
    },
    cli: { ...manifest.cli, bundle: pointer(manifest.cli?.bundle, "cli.bundle") },
    web: { ...manifest.web, manifest: pointer(manifest.web?.manifest, "web.manifest") },
    ...(stagedManifest.assets !== undefined
      ? {
          assets: {
            ...stagedManifest.assets,
            dir: pointer(stagedManifest.assets.dir, "assets.dir"),
          },
        }
      : {}),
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
    await fs.cp(path.join(resolvedDir, "store"), path.join(staging, "store"), {
      recursive: true,
      verbatimSymlinks: true,
    });
    const copiedTree = await assertNoSymlinkTree(path.join(staging, "store"), "store");
    if (!copiedTree.ok) throw new CarriedStoreInvalidError(copiedTree.reason);

    if (installedPlugins.length > 0 && manifest.assets !== undefined) {
      const assetsChain = await assertNoSymlinkChain(
        staging,
        manifest.assets.dir.split("/"),
        "dir",
        { requireExist: true },
      );
      if (!assetsChain.ok) throw new CarriedStoreInvalidError(assetsChain.reason);
      const stagedAssetsDir = path.join(staging, ...manifest.assets.dir.split("/"));
      for (const pkgName of installedPlugins) {
        await fs.rm(path.join(stagedAssetsDir, "archives", pluginArchiveFilename(pkgName)), {
          force: true,
        });
        await fs.rm(path.join(stagedAssetsDir, "plugins", "node_modules", ...pkgName.split("/")), {
          recursive: true,
          force: true,
        });
      }
    }

    if (paired !== null) {
      const assetsRel = stagedManifest.assets!.dir;
      const stagedAssetsDir = path.join(staging, ...assetsRel.split("/"));
      if (manifest.assets !== undefined) {
        const assetsChain = await assertNoSymlinkChain(staging, assetsRel.split("/"), "dir", {
          requireExist: true,
        });
        if (!assetsChain.ok) throw new CarriedStoreInvalidError(assetsChain.reason);
      } else {
        await fs.mkdir(stagedAssetsDir, { recursive: true });
      }
      await fs.rm(path.join(stagedAssetsDir, ...APP_PLUGINS_PREFIX.split("/")), {
        recursive: true,
        force: true,
      });
      if (paired.mode === "archive") {
        const archivesDir = path.join(stagedAssetsDir, "archives");
        await fs.mkdir(archivesDir, { recursive: true });
        packAppPluginsTar(paired.dir, paired.rels, path.join(archivesDir, APP_PLUGINS_ARCHIVE));
        if (manifest.assets === undefined) {
          await fs.writeFile(path.join(stagedAssetsDir, ".materialized"), "app-plugins", {
            flush: true,
          });
        }
      } else {
        for (const rel of paired.rels) {
          const srcFile = path.join(paired.dir, ...rel.split("/"));
          const st = lstatSync(srcFile);
          if (st.isSymbolicLink() || !st.isFile()) {
            throw new CarriedStoreInvalidError(`invalid file in app-plugins: ${rel}`);
          }
          const dstFile = path.join(
            stagedAssetsDir,
            ...APP_PLUGINS_PREFIX.split("/"),
            ...rel.split("/"),
          );
          await fs.mkdir(path.dirname(dstFile), { recursive: true });
          await fs.copyFile(srcFile, dstFile);
          await fs.chmod(dstFile, (st.mode & 0o111) !== 0 ? 0o755 : 0o644);
        }
      }
    }

    const stagedValid = await validateCarriedSelection(staging, stagedManifest, {
      checkWebArchive: true,
    });
    if (!stagedValid.ok) throw new CarriedStoreInvalidError(stagedValid.reason);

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
      const destAssetsDir =
        stamped.assets?.dir !== undefined
          ? path.join(resolvedTarget, ...stamped.assets.dir.split("/"))
          : null;
      const destHasPlugins =
        paired === null ||
        (destAssetsDir !== null &&
          (paired.mode === "archive"
            ? listArchiveFiles(destAssetsDir).includes(APP_PLUGINS_ARCHIVE)
            : lstatSync(
                path.join(destAssetsDir, ...APP_PLUGINS_PREFIX.split("/"), "package.json"),
                {
                  throwIfNoEntry: false,
                },
              )?.isFile() === true));
      if (!destValid.ok || !destHasPlugins) {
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

function packAppPluginsTar(dir: string, rels: readonly string[], outFile: string): void {
  tar.createSync(
    {
      gzip: true,
      file: outFile,
      cwd: dir,
      portable: true,
      mtime: new Date(0),
      prefix: APP_PLUGINS_PREFIX,
      noDirRecurse: true,
    },
    // Prefix `./` for tar only so node-tar treats scoped `@pkg/...` paths literally.
    rels.map((rel) => `./${rel}`),
  );
}
