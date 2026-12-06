import { libraryAlias, libraryVitestConfig } from "../../vitest.shared.js";

// title-usage.test.ts exercises ChannelHub, TitleGenerator, and SessionsRepo from
// library/session without adding a circular dependency from observability to session.
export default libraryVitestConfig({
  aliases: [libraryAlias("session")],
});
