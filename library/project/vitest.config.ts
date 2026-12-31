import { libraryAlias, libraryVitestConfig } from "../../vitest.shared.js";

// standalone-app.ts wires observability without adding a cycle from project to observability;
// aliasing http keeps HttpError on one module graph across project and observability sources.
export default libraryVitestConfig({
  setupFiles: ["./test/setup/library-host.ts"],
  aliases: [libraryAlias("http"), libraryAlias("observability")],
});
