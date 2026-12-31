import { libraryAlias, libraryVitestConfig } from "../../vitest.shared.js";

// Undeclared test-only siblings (project, trace) avoid cycles; aliasing http keeps
// HttpError on one module graph across setting and those source siblings.
export default libraryVitestConfig({
  aliases: [libraryAlias("http"), libraryAlias("project"), libraryAlias("trace")],
});
