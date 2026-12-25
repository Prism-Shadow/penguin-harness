import { libraryVitestConfig } from "../../vitest.shared.js";

// All runtime dependencies are declared workspace:* edges in library/platform/package.json;
// nothing here imports @prismshadow/penguin-server.
export default libraryVitestConfig({ excludeWeb: false });
