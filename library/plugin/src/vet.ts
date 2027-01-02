/**
 * Plugin package admission (vetting) for directories installed or linked into `<root>/plugins/`.
 *
 * Admission rule:
 * - Any package with a valid `package.json` confined inside its package root is a valid plugin
 *   (including pure native binary or pure data backing packages that ship no skills, hooks, MCP
 *   servers, workbenches, or server modules). Non-bootable packages stay on disk in `<root>/plugins/`
 *   and are never added to `.project_config.toml` `[plugins]`.
 * - A package is refused (`not_a_plugin`) ONLY when:
 *   1. it lacks a valid regular-file `package.json` inside its root,
 *   2. it ships an `ifaces.json` that escapes its root, is unreadable/oversized, is malformed,
 *      or declares runtime modules with a missing/escaping code entry, or
 *   3. it explicitly declares runtime modules in `package.json` (`penguin.modules` /
 *      `penguinHarness.modules`) without a valid `ifaces.json`.
 */
import fs from "node:fs";
import path from "node:path";
import {
  hasLibraryContributions,
  IFACES_FILE,
  packageEntry,
  parsePluginIfaceTable,
} from "@prismshadow/penguin-core";

/** Outcome of vetting a package directory installed under `<root>/plugins/node_modules/`. */
export type PluginVetResult =
  { ok: true; library: boolean; modules: boolean } | { ok: false; reason: string };

/** Whether `candidateReal` resolves strictly inside `rootReal`. */
export function isInsideRoot(rootReal: string, candidateReal: string): boolean {
  const rel = path.relative(rootReal, candidateReal);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function readConfinedFile(
  rootReal: string,
  targetPath: string,
): { kind: "missing" } | { kind: "ok"; text: string } | { kind: "error"; reason: string } {
  let lstat: fs.Stats;
  try {
    lstat = fs.lstatSync(targetPath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { kind: "missing" };
    return {
      kind: "error",
      reason: `cannot inspect ${path.basename(targetPath)}: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
  let real: string;
  try {
    real = fs.realpathSync(targetPath);
  } catch (err) {
    return {
      kind: "error",
      reason: `${path.basename(targetPath)} cannot be resolved: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
  if (!isInsideRoot(rootReal, real)) {
    return {
      kind: "error",
      reason: `${path.basename(targetPath)} resolves outside the package root`,
    };
  }
  let stat: fs.Stats;
  try {
    stat = lstat.isSymbolicLink() ? fs.statSync(real) : lstat;
  } catch (err) {
    return {
      kind: "error",
      reason: `${path.basename(targetPath)} cannot be read: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
  if (!stat.isFile()) {
    return { kind: "error", reason: `${path.basename(targetPath)} is not a regular file` };
  }
  try {
    return { kind: "ok", text: fs.readFileSync(real, "utf8") };
  } catch (err) {
    return {
      kind: "error",
      reason: `cannot read ${path.basename(targetPath)}: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/** Outcome of resolving and confining a package directory's standard root code entry. */
export type ConfinedEntryResult =
  { status: "none" } | { status: "ok"; path: string } | { status: "invalid"; reason: string };

/**
 * Resolves a package directory's root code entry (`packageEntry(dir)`) and verifies realpath
 * containment, regular-file status, absence of shadowing nested `package.json` manifests, and
 * optionally absence of `node_modules` segments. Shared by `vet.ts` and flat-base `loader.ts`.
 */
export function resolveConfinedPackageEntry(
  dir: string,
  options: { rootReal?: string; explicitEntry?: boolean; rejectNodeModules?: boolean } = {},
): ConfinedEntryResult {
  let rootReal = options.rootReal;
  if (rootReal === undefined) {
    try {
      rootReal = fs.realpathSync(dir);
    } catch (err) {
      return {
        status: "invalid",
        reason: `its package root cannot be resolved: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }
  const explicitEntry = options.explicitEntry ?? false;
  const entry = packageEntry(dir);
  if (entry === null) return { status: "none" };
  let real: string;
  try {
    real = fs.realpathSync(entry);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      if (!explicitEntry) return { status: "none" };
      return { status: "invalid", reason: "its declared code entry file does not exist" };
    }
    return {
      status: "invalid",
      reason: `its code entry cannot be resolved: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
  if (!isInsideRoot(rootReal, real)) {
    return { status: "invalid", reason: "its code entry resolves outside the package root" };
  }
  if (
    options.rejectNodeModules === true &&
    path.relative(rootReal, real).split(path.sep).includes("node_modules")
  ) {
    return { status: "invalid", reason: "its code entry lies inside node_modules" };
  }
  try {
    const stat = fs.statSync(real);
    if (!stat.isFile()) {
      return { status: "invalid", reason: "its code entry is not a regular file" };
    }
    // Reject entries escaping `stopDir` or hidden behind a nested `package.json` along EITHER the
    // lexical path (which `loader.ts` walks from the entry file) OR the canonical path.
    const hasNestedManifest = (startDir: string, stopDir: string): boolean => {
      const stop = path.resolve(stopDir);
      let cursor = path.resolve(startDir);
      while (cursor !== stop) {
        if (fs.existsSync(path.join(cursor, "package.json"))) return true;
        const parent = path.dirname(cursor);
        if (parent === cursor) return true;
        cursor = parent;
      }
      return false;
    };
    if (
      hasNestedManifest(path.dirname(entry), dir) ||
      hasNestedManifest(path.dirname(real), rootReal)
    ) {
      return {
        status: "invalid",
        reason: "its code entry lies inside a nested package.json shadowing the package root",
      };
    }
    return { status: "ok", path: real };
  } catch (err) {
    return {
      status: "invalid",
      reason: `its code entry cannot be read: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

function declaresModulesInManifest(manifest: Record<string, unknown>): boolean {
  for (const key of ["penguin", "penguinHarness"] as const) {
    const section = manifest[key];
    if (section !== null && typeof section === "object") {
      const modules = (section as { modules?: unknown }).modules;
      if (Array.isArray(modules) && modules.length > 0) return true;
    }
  }
  return false;
}

function declaresExplicitCodeEntry(manifest: Record<string, unknown>): boolean {
  if (manifest.main !== undefined) return true;
  const exp = manifest.exports;
  if (exp === undefined) return false;
  if (typeof exp === "string" || Array.isArray(exp)) return true;
  if (exp !== null && typeof exp === "object") {
    const keys = Object.keys(exp as Record<string, unknown>);
    // Subpath-only maps (`{ "./driver": "..." }`) do not declare a root runtime entry.
    return keys.length > 0 && (keys.includes(".") || keys.every((k) => !k.startsWith(".")));
  }
  return false;
}

const MAX_VET_ENTRIES = 10_000;

function findSpecialEntry(
  rootReal: string,
): { kind: "ok" } | { kind: "special"; rel: string } | { kind: "too_many" } {
  let seen = 0;
  const walk = (at: string, rel: string): ReturnType<typeof findSpecialEntry> => {
    const dir = fs.opendirSync(at);
    try {
      for (let entry = dir.readSync(); entry !== null; entry = dir.readSync()) {
        if (entry.name === "node_modules" || entry.name === ".git") continue;
        seen += 1;
        if (seen > MAX_VET_ENTRIES) return { kind: "too_many" };
        const childRel = rel === "" ? entry.name : `${rel}/${entry.name}`;
        if (entry.isSymbolicLink() || (!entry.isFile() && !entry.isDirectory())) {
          return { kind: "special", rel: childRel };
        }
        if (entry.isDirectory()) {
          const hit = walk(path.join(at, entry.name), childRel);
          if (hit.kind !== "ok") return hit;
        }
      }
      return { kind: "ok" };
    } finally {
      dir.closeSync();
    }
  };
  return walk(rootReal, "");
}

/** Vets an installed or linked plugin package directory against PenguinHarness admission rules. */
export function vetPluginDirectory(dir: string): PluginVetResult {
  let rootReal: string;
  try {
    rootReal = fs.realpathSync(dir);
    if (!fs.statSync(rootReal).isDirectory()) {
      return { ok: false, reason: "plugin path is not a directory" };
    }
  } catch {
    return { ok: false, reason: "plugin directory does not exist" };
  }

  const pkgRead = readConfinedFile(rootReal, path.join(rootReal, "package.json"));
  if (pkgRead.kind !== "ok") {
    return {
      ok: false,
      reason:
        pkgRead.kind === "missing"
          ? "carries no valid package.json naming the package"
          : pkgRead.reason,
    };
  }
  let manifest: Record<string, unknown>;
  try {
    const raw = JSON.parse(pkgRead.text) as unknown;
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
      return { ok: false, reason: "carries no valid package.json naming the package" };
    }
    manifest = raw as Record<string, unknown>;
  } catch {
    return { ok: false, reason: "carries a malformed package.json" };
  }
  if (typeof manifest.name !== "string" || manifest.name.trim() === "") {
    return { ok: false, reason: "carries no valid package.json naming the package" };
  }

  let scan: ReturnType<typeof findSpecialEntry>;
  try {
    scan = findSpecialEntry(rootReal);
  } catch (err) {
    return {
      ok: false,
      reason: `cannot scan package files: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
  if (scan.kind === "too_many") {
    return { ok: false, reason: `exceeds the ${MAX_VET_ENTRIES}-entry package scan limit` };
  }
  if (scan.kind === "special") {
    return { ok: false, reason: `contains a symlink or special file (${scan.rel})` };
  }

  const ifacesRead = readConfinedFile(rootReal, path.join(rootReal, IFACES_FILE));
  if (ifacesRead.kind === "error") {
    return { ok: false, reason: ifacesRead.reason };
  }
  if (ifacesRead.kind === "ok") {
    let table;
    try {
      table = parsePluginIfaceTable(ifacesRead.text, path.join(rootReal, IFACES_FILE));
    } catch (err) {
      return {
        ok: false,
        reason: `carries an invalid ${IFACES_FILE}: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
    const declaredModuleNames = [...table.plugin.modules, ...table.plugin.replaces];
    const missingManifests = declaredModuleNames.filter((m) => !Object.hasOwn(table.manifests, m));
    if (missingManifests.length > 0) {
      return {
        ok: false,
        reason: `declares modules missing from ${IFACES_FILE} manifests: ${missingManifests.join(", ")}`,
      };
    }
    const library = hasLibraryContributions(table);
    const declaresModules = declaredModuleNames.length > 0;
    const explicitEntry = declaresExplicitCodeEntry(manifest);
    const entryCheck = resolveConfinedPackageEntry(dir, { rootReal, explicitEntry });

    if (declaresModules) {
      if (entryCheck.status === "ok") {
        return { ok: true, library, modules: true };
      }
      // A content-only library plugin has no `main`/`exports` entry; any explicit entry that is
      // missing/escaping, or any non-library module package without a valid entry, is refused.
      if (library && !explicitEntry && entryCheck.status === "none") {
        return { ok: true, library: true, modules: false };
      }
      return {
        ok: false,
        reason:
          entryCheck.status === "invalid"
            ? `declares server modules in ${IFACES_FILE}, yet ${entryCheck.reason}`
            : `declares server modules in ${IFACES_FILE}, yet its code entry file does not exist`,
      };
    }
    return { ok: true, library, modules: false };
  }

  if (declaresModulesInManifest(manifest)) {
    return {
      ok: false,
      reason: `declares runtime modules without a valid ${IFACES_FILE} (its build must run penguin-kit build)`,
    };
  }

  return { ok: true, library: false, modules: false };
}
