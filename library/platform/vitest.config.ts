import { libraryAlias, libraryVitestConfig } from "../../vitest.shared.js";

export default libraryVitestConfig({
  aliases: [libraryAlias("scope")],
  excludeWeb: false,
});
