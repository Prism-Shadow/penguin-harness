import { libraryAlias, libraryVitestConfig } from "../../vitest.shared.js";

// Keep HttpError on one module graph between machine (source) and trace (otherwise pnpm's
// injected copy of trace evaluates a second HttpError class and sendError fails instanceof).
export default libraryVitestConfig({
  aliases: [libraryAlias("http"), libraryAlias("trace")],
});
