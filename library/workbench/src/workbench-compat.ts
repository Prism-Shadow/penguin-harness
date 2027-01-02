/**
 * BACKWARD COMPATIBILITY: remove at 0.3.0.
 * Owner: Workbench maintainers (`library/workbench`), once `@penguinharness/rsi-workbench` replaces
 * its legacy keys and supported installs have migrated.
 * In-memory normalization of only the two legacy `@prismshadow/penguin-server#` workbench keys.
 */
import type {
  IfaceDecl,
  IfaceTable,
  Manifest,
  Requirement,
} from "@prismshadow/penguin-core/kernel";

const LEGACY_HOST_IFACE = "@prismshadow/penguin-server#WorkbenchHost";
const LEGACY_MAIN_IFACE = "@prismshadow/penguin-server#WorkbenchMain";

function normalizeLegacyIface(ref: string, hostIface: string, mainIface: string): string {
  if (ref === LEGACY_HOST_IFACE) return hostIface;
  if (ref === LEGACY_MAIN_IFACE) return mainIface;
  return ref;
}

export function normalizeLegacyWorkbenchManifest(
  manifest: Manifest,
  hostIface: string,
  mainIface: string,
): Manifest {
  let changed = false;
  const requires: Record<string, Requirement> = {};
  for (const [alias, need] of Object.entries(manifest.requires)) {
    const iface = normalizeLegacyIface(need.iface, hostIface, mainIface);
    if (iface !== need.iface) changed = true;
    requires[alias] = iface === need.iface ? need : { ...need, iface };
  }
  const provides: Record<string, string> = {};
  for (const [alias, ref] of Object.entries(manifest.provides)) {
    const next = normalizeLegacyIface(ref, hostIface, mainIface);
    if (next !== ref) changed = true;
    provides[alias] = next;
  }
  return changed ? { ...manifest, requires, provides } : manifest;
}

export function normalizeLegacyHarnessTable(
  table: IfaceTable,
  hostIface: string,
  mainIface: string,
): IfaceTable {
  if (
    !Object.hasOwn(table.ifaces, LEGACY_HOST_IFACE) &&
    !Object.hasOwn(table.ifaces, LEGACY_MAIN_IFACE)
  ) {
    return table;
  }
  const ifaces: Record<string, IfaceDecl> = {};
  for (const [ifaceKey, decl] of Object.entries(table.ifaces)) {
    const next = normalizeLegacyIface(ifaceKey, hostIface, mainIface);
    if (next === ifaceKey || !Object.hasOwn(table.ifaces, next)) {
      ifaces[next] = decl;
    }
  }
  return { ifaces, types: table.types };
}
