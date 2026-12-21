/** Discover, validate, and lay a carried harness store into a data root without re-encoding its artifacts. */
import { createHash } from "node:crypto";
import { existsSync, type Stats } from "node:fs";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import zlib from "node:zlib";
import type { Manifest } from "@prismshadow/penguin-hmr/manifest";

export interface CarriedSource {
  repo: string;
  revision: string;
  channel: "shipped-image";
  image: string;
}

export type ValidationResult = { ok: true } | { ok: false; reason: string };

/** Thrown when a carried store or target storage path fails structural or symlink validation. */
export class CarriedStoreInvalidError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CarriedStoreInvalidError";
  }
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** The store carried by npm, release tarballs and container program layouts. */
export function carriedStore(argv1: string | undefined = process.argv[1]): string | null {
  if (!argv1 || path.basename(path.dirname(argv1)) !== "dist") return null;
  const beside = path.join(path.dirname(argv1), "hmr");
  if (existsSync(path.join(beside, "harness.json"))) return beside;
  // The server publishes import-only exports. Resolve the dependency's search roots
  // rather than asking CommonJS resolution to select an entry it cannot import.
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
  const root = path.resolve(baseDir);
  let cur = root;
  const walked: string[] = [];
  for (let i = -1; i < segments.length; i += 1) {
    if (i >= 0) {
      const seg = segments[i]!;
      cur = path.join(cur, seg);
      walked.push(seg);
    }
    const label = walked.length > 0 ? walked.join("/") : root;
    let st: Stats;
    try {
      st = await fs.lstat(cur);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        return options?.requireExist ? { ok: false, reason: `${label} is missing` } : { ok: true };
      }
      return { ok: false, reason: `${label} could not be inspected: ${errMsg(err)}` };
    }
    if (st.isSymbolicLink()) {
      return { ok: false, reason: `linked Home storage path is not allowed: ${label}` };
    }
    const isLast = i === segments.length - 1;
    if (isLast && segments.length > 0 && leafKind === "file") {
      if (!st.isFile()) return { ok: false, reason: `${label} is not a regular file` };
    } else if (!isLast || leafKind !== "file") {
      if (!st.isDirectory()) return { ok: false, reason: `${label} is not a directory` };
    }
  }
  return { ok: true };
}

export async function assertNoSymlinkTree(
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
    if (st.isSymbolicLink()) {
      return { ok: false, reason: `linked path is not allowed: ${rel}` };
    }
    if (st.isDirectory()) {
      // Unpacked asset archives (`.unpacked/`) are created at runtime from verified `.tgz`
      // archives and may contain package `.bin` symlinks; `.unpacked` itself was checked above.
      if (options?.skipUnpackedAssets && path.basename(abs) === ".unpacked") continue;
      let entries: string[];
      try {
        entries = await fs.readdir(abs);
      } catch (err) {
        return { ok: false, reason: `${rel} could not be listed: ${errMsg(err)}` };
      }
      for (const name of entries) {
        stack.push({ abs: path.join(abs, name), rel: `${rel}/${name}` });
      }
    } else if (!st.isFile()) {
      return { ok: false, reason: `unsupported file type in carried store: ${rel}` };
    }
  }
  return { ok: true };
}

async function validateWebArchive(file: string, pointer: string): Promise<ValidationResult> {
  try {
    const raw = zlib.gunzipSync(await fs.readFile(file)).toString("utf8");
    const parsed = JSON.parse(raw) as { files?: unknown };
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed) ||
      typeof parsed.files !== "object" ||
      parsed.files === null ||
      Array.isArray(parsed.files)
    ) {
      return { ok: false, reason: `web.manifest has invalid structure: ${pointer}` };
    }
    const files = parsed.files as Record<string, unknown>;
    if (typeof files["index.html"] !== "string") {
      return { ok: false, reason: `web.manifest has no index.html: ${pointer}` };
    }
    for (const [rel, content] of Object.entries(files)) {
      if (!isSafeWebRelPath(rel) || typeof content !== "string") {
        return { ok: false, reason: `web.manifest has invalid entry (${rel}): ${pointer}` };
      }
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: `web.manifest is invalid (${pointer}): ${errMsg(err)}` };
  }
}

/**
 * Canonical selection validator for active Homes (`<root>/hmr`) and staged carried-store
 * directories before committing `harness.json`.
 */
export async function validateCarriedSelection(
  hmrDir: string,
  manifest: unknown,
  options?: { checkWebArchive?: boolean },
): Promise<ValidationResult> {
  if (typeof manifest !== "object" || manifest === null || Array.isArray(manifest)) {
    return { ok: false, reason: "harness.json must be a JSON object" };
  }
  const m = manifest as Manifest;
  const checks: Array<[string, unknown, "file" | "dir"]> = [
    ["platform.bundle", m.platform?.bundle, "file"],
    ["cli.bundle", m.cli?.bundle, "file"],
    ["web.manifest", m.web?.manifest, "file"],
  ];
  if (m.assets !== undefined) {
    const dir = typeof m.assets === "object" && m.assets !== null ? m.assets.dir : undefined;
    checks.push(["assets.dir", dir, "dir"]);
  }
  for (const [field, value, kind] of checks) {
    if (!isSafeStorePointer(value)) {
      return { ok: false, reason: `invalid or missing ${field} pointer in harness.json` };
    }
    const parts = value.split("/");
    const check = await assertNoSymlinkChain(hmrDir, parts, kind, { requireExist: true });
    if (!check.ok) return check;
    if (options?.checkWebArchive && field === "web.manifest") {
      const webCheck = await validateWebArchive(path.join(hmrDir, ...parts), value);
      if (!webCheck.ok) return webCheck;
    }
  }
  return { ok: true };
}

export async function readCarriedStore(dir: string): Promise<{
  text: string;
  manifest: Manifest;
  source: CarriedSource;
}> {
  const text = await fs.readFile(path.join(dir, "harness.json"), "utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new CarriedStoreInvalidError(
      `carried store harness.json is not readable JSON: ${errMsg(err)}`,
    );
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new CarriedStoreInvalidError("carried store harness.json must be a JSON object");
  }
  const manifest = parsed as Manifest;
  const image = createHash("sha256").update(text).digest("hex").slice(0, 16);
  return {
    text,
    manifest,
    source: {
      repo: manifest.source?.repo ?? "",
      revision: manifest.source?.revision ?? "",
      channel: "shipped-image",
      image,
    },
  };
}

/**
 * Copy into staging, validate the actual staged contents (no symlinks, valid pointers and
 * readable web archive), move the immutable content into place (repairing non-symlink damage on
 * `EEXIST`, failing closed on symlinks), then atomically commit `harness.json`.
 */
export async function layCarriedStore(
  dir: string,
  target: string,
  options?: { activation?: string; dryRun?: boolean },
): Promise<CarriedSource> {
  const resolvedDir = path.resolve(dir);
  const resolvedTarget = path.resolve(target);

  const harnessSrc = await assertNoSymlinkChain(resolvedDir, ["harness.json"], "file", {
    requireExist: true,
  });
  if (!harnessSrc.ok) throw new CarriedStoreInvalidError(harnessSrc.reason);
  const storeSrc = await assertNoSymlinkChain(resolvedDir, ["store"], "dir", {
    requireExist: true,
  });
  if (!storeSrc.ok) throw new CarriedStoreInvalidError(storeSrc.reason);

  const { manifest, source } = await readCarriedStore(resolvedDir);
  const content = `store/carried/${source.image}`;
  const pointer = (value: unknown, field: string): string => {
    if (!isSafeStorePointer(value)) {
      throw new CarriedStoreInvalidError(
        `invalid carried store pointer (${field}): ${String(value)}`,
      );
    }
    return `${content}/${value.slice("store/".length)}`;
  };
  if (
    manifest.assets !== undefined &&
    (typeof manifest.assets !== "object" ||
      manifest.assets === null ||
      Array.isArray(manifest.assets))
  ) {
    throw new CarriedStoreInvalidError("invalid assets.dir pointer in harness.json");
  }
  const stamped: Manifest & { source: CarriedSource } = {
    ...manifest,
    platform: {
      ...manifest.platform,
      bundle: pointer(manifest.platform?.bundle, "platform.bundle"),
    },
    cli: { ...manifest.cli, bundle: pointer(manifest.cli?.bundle, "cli.bundle") },
    web: { ...manifest.web, manifest: pointer(manifest.web?.manifest, "web.manifest") },
    ...(manifest.assets !== undefined
      ? { assets: { ...manifest.assets, dir: pointer(manifest.assets.dir, "assets.dir") } }
      : {}),
    source: { ...manifest.source, ...source },
  };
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

    // Validate the actual staged contents on disk before touching `<target>`.
    const stagedTree = await assertNoSymlinkTree(path.join(staging, "store"), "store");
    if (!stagedTree.ok) throw new CarriedStoreInvalidError(stagedTree.reason);
    const stagedValid = await validateCarriedSelection(staging, manifest, {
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
      // Symlinks inside an existing target namespace fail closed; non-symlink damage is repaired.
      const destTree = await assertNoSymlinkTree(destination, content, {
        skipUnpackedAssets: true,
      });
      if (!destTree.ok) throw new CarriedStoreInvalidError(destTree.reason);
      const destValid = await validateCarriedSelection(resolvedTarget, stamped, {
        checkWebArchive: true,
      });
      if (!destValid.ok) {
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

    const harnessChain = await assertNoSymlinkChain(resolvedTarget, ["harness.json"], "file");
    if (!harnessChain.ok) throw new CarriedStoreInvalidError(harnessChain.reason);

    // Single atomic selection commit: return immediately with no post-commit revalidator.
    await fs.rename(path.join(staging, "harness.json"), path.join(resolvedTarget, "harness.json"));
    return source;
  } finally {
    await fs.rm(staging, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Whether a carried store holds everything its record names: every pointer resolves
 * beneath the store, to an existing file or directory. `complete.ok` is the answer; when
 * it is false, `reason` says which pointer failed — the caller repairs by laying the
 * carried body again.
 */
export async function carriedStoreComplete(
  storeDir: string,
  pointers: string[],
): Promise<ValidationResult> {
  for (const rel of pointers) {
    if (rel.includes("\\") || rel.split("/").some((part) => part === "..")) {
      return { ok: false, reason: `invalid carried store pointer: store/${rel}` };
    }
    const at = path.join(storeDir, ...rel.split("/"));
    try {
      await fs.access(at);
    } catch {
      return { ok: false, reason: `the carried store lost ${rel}` };
    }
  }
  return { ok: true };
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
