/**
 * The plugin domain's port vocabulary moved to the http domain package
 * (`@prismshadow/penguin-library-http/plugin-ports`, workbenches restack S19) — the
 * TypeScript loader and the interface checker it carried read only node and core, and the
 * workbench domain library needs them without reaching into this package. Re-exported here
 * unchanged so the package's own import sites and the `./ports` export keep one place.
 */
export {
  bindOwnTableListing,
  bindPluginPlatformPorts,
  ownTableListing,
  pluginPlatformPorts,
  PluginChannel,
  PluginChannels,
  PluginClock,
  PluginHmr,
  PluginLog,
  PluginProcessConfig,
  PluginReassembly,
  PluginUninstallWorkbenches,
} from "@prismshadow/penguin-library-http/plugin-ports";
export type {
  OwnTableListingPort,
  PluginPlatformPorts,
  ReassemblyChange,
} from "@prismshadow/penguin-library-http/plugin-ports";
