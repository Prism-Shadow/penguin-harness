/**
 * The workbenches service moved to the workbenches domain package
 * (`@prismshadow/penguin-library-workbench`, `service`); this path re-exports it unchanged
 * so the server's own import paths keep one site.
 */
export {
  contributedAppIcon,
  HOST_IFACE,
  HOST_MODULE,
  loadHints,
  MAIN_IFACE,
  ROOT_MODULE,
  TABS_SLOT,
  WEB_IFACE,
  WEB_MODULE,
  WorkbenchDisabled,
  WorkbenchNotFound,
  WorkbenchService,
} from "@prismshadow/penguin-library-workbench/service";
