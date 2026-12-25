import { libraryAlias, libraryVitestConfig } from "../../vitest.shared.js";

// Test-only undeclared siblings (project, scope, setting, workspace) avoid pnpm cycles;
// aliasing http keeps HttpError on one module graph across auth and those source siblings.
export default libraryVitestConfig({
  aliases: [
    libraryAlias("http"),
    libraryAlias("project"),
    libraryAlias("scope"),
    libraryAlias("setting"),
    libraryAlias("workspace"),
  ],
});
