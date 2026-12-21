import { libraryAlias, libraryVitestConfig } from "../../vitest.shared.js";

// db-upgrade.test.ts verifies migrations against the session repo without
// adding circular dependencies from library/db to higher-level domains.
export default libraryVitestConfig({
  excludeWeb: false,
  aliases: [libraryAlias("session")],
});
