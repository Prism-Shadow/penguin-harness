import { libraryAlias, libraryVitestConfig } from "../../vitest.shared.js";

export default libraryVitestConfig({
  aliases: [libraryAlias("bootstrap", "tarball")],
});
