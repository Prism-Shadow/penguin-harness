/**
 * The sandbox's settings group, as the server has always served it: the group's declaration
 * and its id are `@prismshadow/penguin-library-sandbox`, and this file re-exports them at the
 * path the platform bundle has always found. It also binds the table resolver the group's
 * policy reads go through (./contract.ts in the library): the resolver is the settings
 * machinery's own (../plugin/config.js), which only the server can name.
 */
import { resolveTable } from "@prismshadow/penguin-library-plugin/config";
import { bindSandboxTableResolver } from "@prismshadow/penguin-library-sandbox/contract";

export {
  SANDBOX_GROUP,
  SandboxSettings,
} from "@prismshadow/penguin-library-sandbox/settings-store";

bindSandboxTableResolver(resolveTable);
