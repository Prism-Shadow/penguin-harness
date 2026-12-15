import fs from "node:fs";
import path from "node:path";
import type ts from "typescript";
import type { GenState } from "./types.js";

/** Parsed subset of a dependency package's generated `ifaces.json`. */
export interface LoadedExternalTable {
  readonly file: string;
  readonly pkgDir: string;
  readonly pkgName: string;
  readonly ifaces: Readonly<Record<string, Record<string, unknown>>>;
  readonly aliases: Readonly<Record<string, string>>;
  readonly types: Readonly<Record<string, unknown>>;
  readonly modules: Readonly<
    Record<string, { readonly kind?: string; readonly provides?: Readonly<Record<string, string>> }>
  >;
}

/** One resolved external interface class backed by generated `ifaces.json` metadata. */
export interface ResolvedExternalIface {
  readonly key: string;
  readonly ifaceName: string;
  readonly table: LoadedExternalTable;
}

/** Resolves declaration-file (`.d.ts`) interface classes from dependency packages' generated `ifaces.json`. */
export interface ExternalIfaceResolver {
  resolve(symbol: ts.Symbol): ResolvedExternalIface | null;
  importInto(resolved: ResolvedExternalIface): string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function resolveExportTarget(entry: unknown): string | null {
  if (typeof entry === "string") return entry;
  if (!isRecord(entry)) return null;
  for (const cond of ["default", "import", "node"]) {
    const resolved = resolveExportTarget(entry[cond]);
    if (resolved !== null) return resolved;
  }
  return null;
}

function isInsideDir(rootDir: string, candidate: string): boolean {
  const rel = path.relative(rootDir, candidate);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function resolveTableFile(pkgDir: string, pkg: Record<string, unknown>): string | null {
  const candidates: string[] = [];
  if (isRecord(pkg.exports) && "./ifaces.json" in pkg.exports) {
    const exported = resolveExportTarget(pkg.exports["./ifaces.json"]);
    if (exported !== null) {
      const resolved = path.resolve(pkgDir, exported);
      if (isInsideDir(pkgDir, resolved)) candidates.push(resolved);
    }
  }
  candidates.push(path.join(pkgDir, "ifaces.json"), path.join(pkgDir, "dist", "ifaces.json"));
  for (const candidate of candidates) {
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {
      // Missing candidate; try the next standard location.
    }
  }
  return null;
}

function splitIfaceKey(key: string): { pkg: string; name: string } | null {
  const hash = key.indexOf("#");
  if (hash <= 0 || hash === key.length - 1 || key.indexOf("#", hash + 1) !== -1) return null;
  return { pkg: key.slice(0, hash), name: key.slice(hash + 1) };
}

function loadExternalTable(
  pkgDir: string,
  pkgName: string,
  pkg: Record<string, unknown>,
): LoadedExternalTable | null {
  const file = resolveTableFile(pkgDir, pkg);
  if (file === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  if (
    !isRecord(parsed) ||
    !isRecord(parsed.ifaces) ||
    !isRecord(parsed.types) ||
    !isRecord(parsed.modules)
  ) {
    return null;
  }
  const ifaces: Record<string, Record<string, unknown>> = Object.create(null);
  for (const [k, v] of Object.entries(parsed.ifaces)) {
    if (isRecord(v)) ifaces[k] = v;
  }
  const aliases: Record<string, string> = Object.create(null);
  if (parsed.aliases !== undefined) {
    if (!isRecord(parsed.aliases)) return null;
    for (const [aliasKey, targetKey] of Object.entries(parsed.aliases)) {
      if (typeof targetKey !== "string" || aliasKey === targetKey) return null;
      const fromParts = splitIfaceKey(aliasKey);
      const toParts = splitIfaceKey(targetKey);
      if (fromParts === null || toParts === null || fromParts.name !== toParts.name) return null;
      if (!Object.hasOwn(ifaces, aliasKey) || !Object.hasOwn(ifaces, targetKey)) return null;
      aliases[aliasKey] = targetKey;
    }
    // Reject any alias cycle before trusting the table.
    for (const start of Object.keys(aliases)) {
      let cur = start;
      const seen = new Set<string>();
      while (aliases[cur] !== undefined) {
        if (seen.has(cur)) return null;
        seen.add(cur);
        cur = aliases[cur]!;
      }
    }
  }
  const modules: Record<string, { kind?: string; provides?: Record<string, string> }> =
    Object.create(null);
  for (const [k, v] of Object.entries(parsed.modules)) {
    if (!isRecord(v)) continue;
    const provides: Record<string, string> = Object.create(null);
    if (isRecord(v.provides)) {
      for (const [pk, pv] of Object.entries(v.provides)) {
        if (typeof pv === "string") provides[pk] = pv;
      }
    }
    modules[k] = {
      ...(typeof v.kind === "string" ? { kind: v.kind } : {}),
      provides,
    };
  }
  return {
    file,
    pkgDir,
    pkgName,
    ifaces,
    aliases,
    types: parsed.types,
    modules,
  };
}

function copyClosedSubgraph(
  key: string,
  depTable: LoadedExternalTable,
  targetIfaces: Record<string, Record<string, unknown>>,
  targetTypes: Record<string, unknown>,
  visitedIfaces: Set<string>,
  visitedTypes: Set<string>,
): void {
  if (visitedIfaces.has(key)) return;
  visitedIfaces.add(key);
  const decl = depTable.ifaces[key];
  if (decl === undefined) return;
  if (!(key in targetIfaces)) {
    targetIfaces[key] = structuredClone(decl);
  }
  const walk = (node: unknown): void => {
    if (node === null || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const rec = node as Record<string, unknown>;
    if (typeof rec.iface === "string") {
      let targetKey = rec.iface;
      const seen = new Set<string>();
      while (depTable.aliases[targetKey] !== undefined && !seen.has(targetKey)) {
        seen.add(targetKey);
        targetKey = depTable.aliases[targetKey]!;
      }
      copyClosedSubgraph(
        targetKey,
        depTable,
        targetIfaces,
        targetTypes,
        visitedIfaces,
        visitedTypes,
      );
    }
    if (typeof rec.$ref === "string" && !visitedTypes.has(rec.$ref)) {
      visitedTypes.add(rec.$ref);
      const t = depTable.types[rec.$ref];
      if (t !== undefined) {
        if (!(rec.$ref in targetTypes)) {
          targetTypes[rec.$ref] = structuredClone(t);
        }
        walk(t);
      }
    }
    for (const v of Object.values(rec)) walk(v);
  };
  walk(decl);
}

/**
 * Creates a resolver that recognizes `@Interface()` declarations imported from published `.d.ts`
 * files by consulting the dependency package's generated `ifaces.json` (preserving canonical owner
 * keys, exact signatures, slots, and referenced data types while still rejecting unmarked classes,
 * `@Component`s, and `@Module`s).
 */
export function createExternalIfaceResolver(state: GenState): ExternalIfaceResolver {
  const { ts: tsMod, table, types } = state;

  interface PackageMeta {
    readonly pkgDir: string;
    readonly pkgName: string;
    readonly pkg: Record<string, unknown>;
  }
  const pkgByDir = new Map<string, PackageMeta | null>();
  const tableByPkgDir = new Map<string, LoadedExternalTable | null>();
  const resolvedBySymbol = new Map<ts.Symbol, ResolvedExternalIface | null>();

  const findPackageRoot = (fileName: string): PackageMeta | null => {
    const visited: string[] = [];
    let dir = path.dirname(path.resolve(fileName));
    for (;;) {
      if (pkgByDir.has(dir)) {
        const hit = pkgByDir.get(dir)!;
        for (const d of visited) pkgByDir.set(d, hit);
        return hit;
      }
      visited.push(dir);
      const pkgFile = path.join(dir, "package.json");
      if (fs.existsSync(pkgFile)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(pkgFile, "utf8")) as unknown;
          if (isRecord(parsed) && typeof parsed.name === "string" && parsed.name !== "") {
            const meta: PackageMeta = { pkgDir: dir, pkgName: parsed.name, pkg: parsed };
            for (const d of visited) pkgByDir.set(d, meta);
            return meta;
          }
        } catch {
          // Malformed package.json: stop treating this directory as a package root.
        }
      }
      const parent = path.dirname(dir);
      if (parent === dir) {
        for (const d of visited) pkgByDir.set(d, null);
        return null;
      }
      dir = parent;
    }
  };

  const tableOfPackage = (meta: PackageMeta): LoadedExternalTable | null => {
    if (tableByPkgDir.has(meta.pkgDir)) return tableByPkgDir.get(meta.pkgDir)!;
    const loaded = loadExternalTable(meta.pkgDir, meta.pkgName, meta.pkg);
    tableByPkgDir.set(meta.pkgDir, loaded);
    return loaded;
  };

  const resolve = (symbol: ts.Symbol): ResolvedExternalIface | null => {
    if (resolvedBySymbol.has(symbol)) return resolvedBySymbol.get(symbol)!;
    const decl = (symbol.declarations ?? []).find(
      (d): d is ts.ClassDeclaration =>
        tsMod.isClassDeclaration(d) && d.getSourceFile().isDeclarationFile,
    );
    if (!decl) {
      resolvedBySymbol.set(symbol, null);
      return null;
    }
    const pkgMeta = findPackageRoot(decl.getSourceFile().fileName);
    if (!pkgMeta || pkgMeta.pkgName === state.ownPackage) {
      resolvedBySymbol.set(symbol, null);
      return null;
    }
    const depTable = tableOfPackage(pkgMeta);
    if (!depTable) {
      resolvedBySymbol.set(symbol, null);
      return null;
    }
    const symName = symbol.getName();
    const lookupKey = `${pkgMeta.pkgName}#${symName}`;
    let canonicalKey = lookupKey;
    const seen = new Set<string>();
    while (depTable.aliases[canonicalKey] !== undefined) {
      if (seen.has(canonicalKey)) {
        resolvedBySymbol.set(symbol, null);
        return null;
      }
      seen.add(canonicalKey);
      canonicalKey = depTable.aliases[canonicalKey]!;
    }
    const entry = depTable.ifaces[canonicalKey];
    if (entry === undefined) {
      resolvedBySymbol.set(symbol, null);
      return null;
    }
    if (typeof entry.name === "string" && entry.name !== symName) {
      resolvedBySymbol.set(symbol, null);
      return null;
    }
    // Reject @Component / @Module implementation classes that also appear in `ifaces`:
    // they are implementations, not @Interface() contracts.
    const mod = depTable.modules[symName];
    if (mod !== undefined) {
      const isAbstract = (decl.modifiers ?? []).some(
        (m) => m.kind === tsMod.SyntaxKind.AbstractKeyword,
      );
      if (
        !isAbstract ||
        mod.kind === "component" ||
        Object.values(mod.provides ?? {}).includes(canonicalKey)
      ) {
        resolvedBySymbol.set(symbol, null);
        return null;
      }
    }
    const ifaceName = typeof entry.name === "string" && entry.name !== "" ? entry.name : symName;
    const result: ResolvedExternalIface = { key: canonicalKey, ifaceName, table: depTable };
    resolvedBySymbol.set(symbol, result);
    return result;
  };

  const importInto = (resolved: ResolvedExternalIface): string => {
    copyClosedSubgraph(
      resolved.key,
      resolved.table,
      table,
      types,
      new Set<string>(),
      new Set<string>(),
    );
    return resolved.key;
  };

  return { resolve, importInto };
}
