import { libraryAlias, libraryVitestConfig } from "../../vitest.shared.js";

// sandbox.test.ts opens an in-memory DB and checks data-dirs without adding runtime deps.
export default libraryVitestConfig({
  aliases: [libraryAlias("db"), libraryAlias("http")],
});
