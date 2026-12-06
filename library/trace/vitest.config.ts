import { libraryAlias, libraryVitestConfig } from "../../vitest.shared.js";

// trace tests verify observability recording without creating a trace -> observability cycle.
export default libraryVitestConfig({
  aliases: [libraryAlias("observability")],
});
