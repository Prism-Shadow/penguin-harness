/**
 * The platform assembly's old address: the module tree (PlatformModule, its groups and
 * Startup) and createPlatformDef moved to @prismshadow/penguin-library-platform/platform.
 * This shim binds the server's generated interface table into platformDef so the HMR shell
 * (hmr/platform.ts), the entry (hmr/entry.ts) and the tests keep importing unchanged.
 */
import type { ManifestTable, ModuleClass, ModuleDef } from "@prismshadow/penguin-core/kernel";
import table from "./ifaces.json" with { type: "json" };
import type { HmrCapabilities, ReassemblyChange } from "./hmr/capabilities.js";
import { createPlatformDef } from "@prismshadow/penguin-library-platform/platform";

export * from "@prismshadow/penguin-library-platform/platform";

export function platformDef(
  caps: HmrCapabilities,
  adoptable: (group: string) => boolean,
  plugins: ModuleDef[] = [],
  replace: ReadonlyMap<string, ModuleDef> = new Map(),
  reassemble?: (change?: ReassemblyChange) => Promise<boolean>,
  inherited?: ReadonlyMap<ModuleClass, object>,
): ModuleDef {
  return createPlatformDef(
    table.modules as ManifestTable,
    caps,
    adoptable,
    plugins,
    replace,
    reassemble,
    inherited,
  );
}
