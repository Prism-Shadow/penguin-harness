import { libraryVitestConfig } from "../../vitest.shared.js";

export default libraryVitestConfig({
  setupFiles: ["./test/setup/library-host.ts"],
});
