/**
 * A plugin package as a zip, both ways: what an admin uploads to install a plugin on the server,
 * and what Export downloads. The zip holds the package directory as npm has it — `package.json`
 * at its root, or inside exactly one top-level directory — without `node_modules/`, which an
 * install resolves. An upload may also be a gzipped tarball as `npm pack` writes it (the `.tgz`
 * a release ships): its files sit under one top-level directory, `package/` by npm's convention.
 *
 * On the way in nothing is trusted that has not been checked: a zip's caps are read from the
 * central directory before a byte inflates (as the Skill archive's are), a tarball's are counted
 * as it streams through npm's own parser (tarball.ts), every path is checked for a way out of the
 * package, and the package passes unified admission (`vet.ts`): pure native/data backing packages
 * with a valid `package.json` are admitted without an `ifaces.json`; packages declaring runtime
 * modules require a valid `ifaces.json` and code entry; library plugins are checked with the
 * library's own reader. Installing it is then npm's (plugin/install.ts).
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { strFromU8, unzipSync, zipSync } from "fflate";
import { PLUGIN_NAME_PATTERN, readLibraryPackage } from "@prismshadow/penguin-core";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { PACKAGE_NAME } from "./loader.js";
import { packedFiles } from "./packlist.js";
import { vetPluginDirectory } from "./vet.js";
import { readPackageTarball, TarballError } from "./tarball.js";
import { assertSafeEntryPath } from "@prismshadow/penguin-library-http/skill-import-limits";
import { specialEntries } from "@prismshadow/penguin-library-http/zip-entries";

/** Decoded zip cap: the Skill archive's, which stays within the 20MB body limit after base64. */
export const MAX_PLUGIN_ARCHIVE_BYTES = 14 * 1024 * 1024;
/** A built package (dist/, type declarations, source maps) holds far more files than a Skill. */
export const MAX_PLUGIN_ARCHIVE_FILES = 2000;
export const MAX_PLUGIN_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_PLUGIN_TOTAL_BYTES = 50 * 1024 * 1024;

/** A release version: `1.2.3`, with an optional pre-release and build tag. */
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

export function pluginTooLarge(): HttpError {
  return new HttpError(
    413,
    "plugin_too_large",
    `The plugin package exceeds the archive limits (${MAX_PLUGIN_ARCHIVE_FILES} files, 5MB per file, 50MB in all, a 14MB zip).`,
  );
}

const invalid = (message: string) => new HttpError(400, "plugin_archive_invalid", message);

/** A package name without its scope: the plugin name the library lists it under. */
export function unscopedName(packageName: string): string {
  return packageName.slice(packageName.lastIndexOf("/") + 1);
}

/** An uploaded package, checked: what it is, and its files relative to the package directory. */
export interface PluginArchive {
  name: string;
  version: string;
  files: Map<string, Uint8Array>;
  /** It contributes Skills, a hook package, MCP servers or workbenches (the library lists it). */
  library: boolean;
  /** It carries server modules (a Project's plugin list loads it). */
  modules: boolean;
}

/**
 * `unzipSync` bounded by the plugin caps, read from each entry's declared size before it inflates.
 * A directory entry is turned away before them: it carries no content, yet fflate inflates whatever
 * bytes an accepted entry holds, so it is never inflated, never returned and counts towards nothing.
 */
function unzipBounded(archive: Uint8Array): Record<string, Uint8Array> {
  let files = 0;
  let declared = 0;
  const seenRaw = new Set<string>();
  const seenFolded = new Map<string, string>();
  const seenDirs = new Map<string, string>();
  const seenFiles = new Set<string>();
  return unzipSync(archive, {
    filter: ({ name, originalSize }) => {
      if (name.endsWith("/")) return false;
      files += 1;
      declared += originalSize;
      if (
        files > MAX_PLUGIN_ARCHIVE_FILES ||
        originalSize > MAX_PLUGIN_FILE_BYTES ||
        declared > MAX_PLUGIN_TOTAL_BYTES
      ) {
        throw pluginTooLarge();
      }
      try {
        assertSafeEntryPath(name);
      } catch (err) {
        throw invalid(err instanceof Error ? err.message : String(err));
      }
      if (name.includes("\\") || name.startsWith("/") || name.includes("//")) {
        throw invalid(`Invalid zip entry path: ${name}`);
      }
      const segments = name.split("/");
      if (segments.some((seg) => seg === "" || seg === "." || seg === "..")) {
        throw invalid(`Invalid zip entry path (non-canonical segment): ${name}`);
      }
      if (seenRaw.has(name)) {
        throw invalid(`Zip archive contains duplicate entry path '${name}'.`);
      }
      seenRaw.add(name);
      const folded = name.normalize("NFC").toLowerCase();
      const prior = seenFolded.get(folded);
      if (prior !== undefined) {
        throw invalid(
          `Zip archive contains colliding entry paths '${prior}' and '${name}' that resolve to the same destination.`,
        );
      }
      if (seenDirs.has(folded)) {
        throw invalid(`Zip archive entry '${name}' collides with a parent directory path.`);
      }
      for (let i = 1; i < segments.length; i++) {
        const rawDir = segments.slice(0, i).join("/");
        const dirPrefix = rawDir.normalize("NFC").toLowerCase();
        if (seenFiles.has(dirPrefix)) {
          throw invalid(`Zip archive entry '${name}' collides with a file at '${dirPrefix}'.`);
        }
        const existingDir = seenDirs.get(dirPrefix);
        if (existingDir !== undefined && existingDir !== rawDir) {
          throw invalid(
            `Zip archive contains colliding directory spellings '${existingDir}' and '${rawDir}'.`,
          );
        }
        seenDirs.set(dirPrefix, rawDir);
      }
      seenFolded.set(folded, name);
      seenFiles.add(folded);
      return true;
    },
  });
}

/**
 * Refuses a file no plugin package carries: `node_modules/`, which an install resolves, and a
 * `.npmrc`, which would configure npm on the server.
 */
function refuseForeignFile(name: string, segments: readonly string[]): void {
  if (segments.includes("node_modules")) {
    throw invalid(
      `node_modules is not part of a plugin package — installing it resolves the dependencies: ${name}`,
    );
  }
  // npm reads a .npmrc in the directory it runs in, and the package is packed in its own:
  // one in the archive would configure npm on the server. npm never packs one into a package.
  if (segments.at(-1) === ".npmrc") {
    throw invalid(
      `.npmrc is not part of a plugin package — it would configure npm on the server: ${name}`,
    );
  }
}

/** Whether an upload is gzipped (a `.tgz`), by its magic bytes. */
const isGzip = (archive: Uint8Array): boolean =>
  archive.byteLength >= 2 && archive[0] === 0x1f && archive[1] === 0x8b;

/**
 * A gzipped package tarball's files, by their path inside the package (the top-level directory
 * dropped). npm's parser refuses a path leaving the package (absolute, `..`, a backslash), two
 * paths a file system would take for one, and anything past the file count or the unpacked total;
 * links and devices are skipped. Each file is then held to the per-file cap.
 */
function tarballPackageFiles(archive: Uint8Array): Map<string, Uint8Array> {
  let entries: ReturnType<typeof readPackageTarball>;
  try {
    entries = readPackageTarball(archive, {
      maxUnpackedBytes: MAX_PLUGIN_TOTAL_BYTES,
      maxFiles: MAX_PLUGIN_ARCHIVE_FILES,
    });
  } catch (err) {
    if (!(err instanceof TarballError)) throw err;
    if (/more than/.test(err.message)) throw pluginTooLarge();
    throw invalid(`The package tarball is refused: ${err.message}.`);
  }
  if (entries.size === 0) throw invalid("The package tarball contains no files.");
  const rel = new Map<string, Uint8Array>();
  for (const [name, { data }] of entries) {
    if (data.byteLength > MAX_PLUGIN_FILE_BYTES) throw pluginTooLarge();
    refuseForeignFile(name, name.split("/"));
    rel.set(name, data);
  }
  if (!rel.has("package.json")) {
    throw invalid(
      "The tarball must hold package.json inside its one top-level directory, as npm pack writes it.",
    );
  }
  return rel;
}

/**
 * Decodes and checks an uploaded plugin package: a zip, or a gzipped tarball as `npm pack` writes
 * it. Refuses (400 `plugin_archive_invalid`, saying why) a corrupt or empty archive, a path
 * leaving the package, `node_modules/`, a `.npmrc`, a layout without package.json at the top, a
 * package.json without a valid npm name — whose unscoped part is a plugin name — or release
 * version, and a package that is not a plugin or that the library would not read; 413
 * `plugin_too_large` over the caps.
 */
export async function parsePluginArchive(archive: Uint8Array): Promise<PluginArchive> {
  if (archive.byteLength === 0) throw invalid("The zip archive is empty.");
  if (archive.byteLength > MAX_PLUGIN_ARCHIVE_BYTES) throw pluginTooLarge();
  const rel = isGzip(archive) ? tarballPackageFiles(archive) : zipPackageFiles(archive);
  return checkPackage(rel);
}

/** A zip's files, by their path inside the package (the one top-level directory dropped, if any). */
function zipPackageFiles(archive: Uint8Array): Map<string, Uint8Array> {
  let special: string[];
  try {
    special = specialEntries(archive, { tooLarge: () => pluginTooLarge() });
  } catch (err) {
    if (err instanceof HttpError && err.status === 413) throw err;
    throw invalid(err instanceof Error ? err.message : "The upload is not a valid zip archive.");
  }
  if (special.length > 0) {
    throw invalid(
      `The zip archive contains unsupported special files (such as symlinks): ${special.join(", ")}`,
    );
  }
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipBounded(archive);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw invalid("The upload is not a valid zip archive.");
  }
  const files = Object.entries(entries).filter(([name]) => !name.endsWith("/"));
  if (files.length === 0) throw invalid("The zip archive contains no files.");
  for (const [name] of files) {
    try {
      assertSafeEntryPath(name);
    } catch (err) {
      throw invalid(err instanceof Error ? err.message : String(err));
    }
    if (name.includes("\\") || name.startsWith("/") || name.includes("//")) {
      throw invalid(`Invalid zip entry path: ${name}`);
    }
    const segments = name.split("/");
    if (segments.some((seg) => seg === "" || seg === "." || seg === "..")) {
      throw invalid(`Invalid zip entry path (non-canonical segment): ${name}`);
    }
    refuseForeignFile(name, segments);
  }
  const names = files.map(([name]) => name);
  let prefix = "";
  if (!names.includes("package.json")) {
    const tops = new Set(names.map((name) => name.split("/", 1)[0]!));
    const dir = tops.size === 1 ? [...tops][0]! : undefined;
    if (dir === undefined || !names.includes(`${dir}/package.json`)) {
      throw invalid(
        "The zip must contain package.json at its root, or exactly one top-level directory containing it.",
      );
    }
    prefix = `${dir}/`;
  }
  const rel = new Map<string, Uint8Array>();
  const seenFolded = new Map<string, string>();
  for (const [name, data] of files) {
    const at = name.slice(prefix.length);
    // A file named like the top-level directory leaves nothing once the prefix is off.
    if (at === "") throw invalid(`Invalid zip entry path (names a directory): ${name}`);
    const folded = at.normalize("NFC").toLowerCase();
    const existing = seenFolded.get(folded);
    if (existing !== undefined) {
      throw invalid(
        `Zip archive contains colliding entry paths '${existing}' and '${at}' that resolve to the same destination.`,
      );
    }
    seenFolded.set(folded, at);
    rel.set(at, data);
  }
  return rel;
}

/** The checks every upload passes, whatever archive it came in: the manifest, then admission. */
async function checkPackage(rel: ReadonlyMap<string, Uint8Array>): Promise<PluginArchive> {
  let manifest: { name?: unknown; version?: unknown };
  try {
    manifest = JSON.parse(strFromU8(rel.get("package.json")!)) as typeof manifest;
  } catch {
    throw invalid("package.json is not valid JSON.");
  }
  const name = manifest.name;
  if (typeof name !== "string" || !PACKAGE_NAME.test(name)) {
    throw invalid(
      "package.json must name the package with a valid npm name (`name` or `@scope/name`).",
    );
  }
  if (!PLUGIN_NAME_PATTERN.test(unscopedName(name))) {
    throw invalid(
      `${JSON.stringify(name)} is not a plugin name: letters, digits, "_" and "-" only.`,
    );
  }
  if (typeof manifest.version !== "string" || !SEMVER.test(manifest.version)) {
    throw invalid("package.json must carry a release version such as 1.2.0.");
  }

  // Vet the exact publishable file set that `installFiles` will pack (applying package.json
  // `files` and `.npmignore` once), while returning the original validated `rel` map so the
  // installer runs that single pack pass once without dropping `.npmignore` exceptions.
  const published = new Map<string, Uint8Array>(
    packedFiles(rel).map((entry) => [entry, rel.get(entry)!]),
  );
  if (rel.has("ifaces.json") && !published.has("ifaces.json")) {
    throw invalid(
      `ifaces.json is present in the archive but excluded by package.json "files" — add "ifaces.json" to "files" so the plugin declaration survives packing.`,
    );
  }
  const { library, modules } = await checkWithLibrary(published);
  return { name, version: manifest.version, files: new Map(rel), library, modules };
}

/**
 * Vets a package's publishable tree (in a temp copy, removed after) under the same unified
 * admission rule used on installed directories: pure native/data backing packages pass without
 * an `ifaces.json`; packages declaring runtime modules require a valid `ifaces.json` and entry;
 * library plugins are additionally checked with `readLibraryPackage`.
 */
async function checkWithLibrary(
  files: ReadonlyMap<string, Uint8Array>,
): Promise<{ library: boolean; modules: boolean }> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-plugin-check-"));
  const inPackage = (err: unknown) =>
    invalid(
      (err instanceof Error ? err.message : String(err))
        .split(dir + path.sep)
        .join("")
        .split(dir)
        .join("."),
    );
  try {
    for (const [rel, bytes] of files) {
      const file = path.join(dir, ...rel.split("/"));
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, bytes);
    }
    const vetted = vetPluginDirectory(dir);
    if (!vetted.ok) {
      throw invalid(vetted.reason);
    }
    if (vetted.library) {
      try {
        readLibraryPackage(dir);
      } catch (err) {
        throw inPackage(err);
      }
    }
    return { library: vetted.library, modules: vetted.modules };
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/**
 * A package directory as the zip Export downloads: every regular file under a single top-level
 * `<rootName>/` directory, `node_modules/` and `.git/` left out, symlinks skipped. The import
 * caps hold on the way out — a package past them could not be imported back (413).
 */
export async function zipPluginPackage(dir: string, rootName: string): Promise<Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  const seenFolded = new Map<string, string>();
  const seenDirs = new Map<string, string>();
  let count = 0;
  let total = 0;
  const walk = async (at: string, rel: string): Promise<void> => {
    const entries = await fs.readdir(at, { withFileTypes: true });
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      if (entry.name === "node_modules" || entry.name === ".git") continue;
      const child = path.join(at, entry.name);
      const childRel = rel === "" ? entry.name : `${rel}/${entry.name}`;
      if (entry.isDirectory()) {
        await walk(child, childRel);
      } else if (entry.isFile()) {
        const fullEntryPath = `${rootName}/${childRel}`;
        const segments = fullEntryPath.split("/");
        const folded = fullEntryPath.normalize("NFC").toLowerCase();
        const prior = seenFolded.get(folded);
        if (prior !== undefined) {
          throw invalid(
            `Package contains colliding paths '${prior}' and '${fullEntryPath}' that cannot round-trip.`,
          );
        }
        if (seenDirs.has(folded)) {
          throw invalid(
            `Package path '${fullEntryPath}' collides with directory '${seenDirs.get(folded)}' and cannot round-trip.`,
          );
        }
        for (let i = 1; i < segments.length; i++) {
          const rawDir = segments.slice(0, i).join("/");
          const dirKey = rawDir.normalize("NFC").toLowerCase();
          if (seenFolded.has(dirKey)) {
            throw invalid(
              `Package directory '${rawDir}' collides with file '${seenFolded.get(dirKey)}' and cannot round-trip.`,
            );
          }
          const existingDir = seenDirs.get(dirKey);
          if (existingDir !== undefined && existingDir !== rawDir) {
            throw invalid(
              `Package contains colliding directory spellings '${existingDir}' and '${rawDir}' that cannot round-trip.`,
            );
          }
          seenDirs.set(dirKey, rawDir);
        }
        seenFolded.set(folded, fullEntryPath);
        const bytes = await fs.readFile(child);
        count += 1;
        total += bytes.byteLength;
        if (
          count > MAX_PLUGIN_ARCHIVE_FILES ||
          bytes.byteLength > MAX_PLUGIN_FILE_BYTES ||
          total > MAX_PLUGIN_TOTAL_BYTES
        ) {
          throw pluginTooLarge();
        }
        out[fullEntryPath] = new Uint8Array(bytes);
      }
    }
  };
  await walk(dir, "");
  const zip = zipSync(out);
  if (zip.byteLength > MAX_PLUGIN_ARCHIVE_BYTES) throw pluginTooLarge();
  return zip;
}

/** The download: the zip as an attachment named `<name>-v<version>.zip` (`<name>.zip` without a version). */
export function pluginArchiveResponse(
  zip: Uint8Array,
  packageName: string,
  version: string,
): Response {
  const name = unscopedName(packageName);
  const fileName = version === "" ? `${name}.zip` : `${name}-v${version}.zip`;
  return new Response(new Uint8Array(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
