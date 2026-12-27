/**
 * Registers the platform's host-shared runtime module namespaces with the plugin loader bridge
 * (`@prismshadow/penguin-library-plugin/host-shared`) so slim library plugins loaded from
 * `<root>/plugins/node_modules/` share the active platform's runtime modules both in dev/packaged
 * installs and inside standalone pushed `platform.bundle.mjs` processes with no sibling
 * `node_modules/`.
 */
import * as core from "@prismshadow/penguin-core";
import * as coreAtomicWrite from "@prismshadow/penguin-core/atomic-write";
import * as coreCli from "@prismshadow/penguin-core/cli";
import * as coreContextLimits from "@prismshadow/penguin-core/context-limits";
import * as coreInterfaces from "@prismshadow/penguin-core/interfaces";
import * as coreKernel from "@prismshadow/penguin-core/kernel";
import * as coreModelConnection from "@prismshadow/penguin-core/model-connection";
import * as coreModelRegistry from "@prismshadow/penguin-core/model-registry";
import * as corePlugin from "@prismshadow/penguin-core/plugin";
import * as corePluginCategories from "@prismshadow/penguin-core/plugin-categories";
import * as corePluginHost from "@prismshadow/penguin-core/plugin-host";
import * as corePluginIndex from "@prismshadow/penguin-core/plugin-index";
import * as corePricingTable from "@prismshadow/penguin-core/pricing-table";
import * as coreRuntimeEnv from "@prismshadow/penguin-core/runtime-env";
import * as coreState from "@prismshadow/penguin-core/state";
import * as coreUsageCost from "@prismshadow/penguin-core/usage-cost";
import * as coreVersion from "@prismshadow/penguin-core/version";
import * as amsp from "@prismshadow/amsp";
import * as amspMarkers from "@prismshadow/amsp/markers";
import * as amspRecords from "@prismshadow/amsp/records";
import * as mmsp from "@prismshadow/mmsp";
import * as mmspCredentials from "@prismshadow/mmsp/credentials";
import * as hono from "hono";
import * as honoCookie from "hono/cookie";
import * as honoStreaming from "hono/streaming";
import * as honoUtilsCookie from "hono/utils/cookie";
import * as yaml from "yaml";
import * as ws from "ws";
import * as tar from "tar";
import * as fflate from "fflate";
import * as smolToml from "smol-toml";
import * as xtermHeadless from "@xterm/headless";
import { registerHostSharedModules } from "@prismshadow/penguin-library-plugin/host-shared";

// Normalize CJS default export so `import xterm from "@xterm/headless"` works identically under
// native Node ESM and esbuild-bundled `platform.bundle.mjs` (where `__toESM` strips `default`).
const xtermExports = (
  "default" in xtermHeadless &&
  xtermHeadless.default !== null &&
  typeof xtermHeadless.default === "object"
    ? xtermHeadless.default
    : xtermHeadless
) as Record<string, unknown>;

/** Exact closed table of host-shared modules for this platform generation. */
export const PLATFORM_HOST_SHARED_MODULES: Readonly<Record<string, Record<string, unknown>>> = {
  "@prismshadow/penguin-core": core,
  "@prismshadow/penguin-core/atomic-write": coreAtomicWrite,
  "@prismshadow/penguin-core/cli": coreCli,
  "@prismshadow/penguin-core/context-limits": coreContextLimits,
  "@prismshadow/penguin-core/interfaces": coreInterfaces,
  "@prismshadow/penguin-core/kernel": coreKernel,
  "@prismshadow/penguin-core/model-connection": coreModelConnection,
  "@prismshadow/penguin-core/model-registry": coreModelRegistry,
  "@prismshadow/penguin-core/plugin": corePlugin,
  "@prismshadow/penguin-core/plugin-categories": corePluginCategories,
  "@prismshadow/penguin-core/plugin-host": corePluginHost,
  "@prismshadow/penguin-core/plugin-index": corePluginIndex,
  "@prismshadow/penguin-core/pricing-table": corePricingTable,
  "@prismshadow/penguin-core/runtime-env": coreRuntimeEnv,
  "@prismshadow/penguin-core/state": coreState,
  "@prismshadow/penguin-core/usage-cost": coreUsageCost,
  "@prismshadow/penguin-core/version": coreVersion,
  "@prismshadow/amsp": amsp,
  "@prismshadow/amsp/markers": amspMarkers,
  "@prismshadow/amsp/records": amspRecords,
  "@prismshadow/mmsp": mmsp,
  "@prismshadow/mmsp/credentials": mmspCredentials,
  hono,
  "hono/cookie": honoCookie,
  "hono/streaming": honoStreaming,
  "hono/utils/cookie": honoUtilsCookie,
  yaml,
  ws,
  tar,
  fflate,
  "smol-toml": smolToml,
  "@xterm/headless": { ...xtermExports, default: xtermExports },
};

/**
 * Publishes this platform generation's runtime modules to the host-shared plugin bridge.
 * Idempotent within the same generation; restores this generation's table on HMR rollback.
 */
export function registerPlatformHostSharedModules(): number {
  return registerHostSharedModules(PLATFORM_HOST_SHARED_MODULES);
}
