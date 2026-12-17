import { defineConfig } from "tsup";

const jsOnly = process.env.PENGUIN_BUILD_JS_ONLY === "1";

export default defineConfig({
  entry: [
    "src/contract.ts",
    "src/index.ts",
    "src/types.ts",
    "src/workspace-files-service.ts",
    "src/workspace-group.ts",
    "src/workspace-guard.ts",
    "src/workspace-archive.ts",
    "src/drafts.ts",
    "src/user-drafts.ts",
    "src/draft-shortcuts.ts",
    "src/directory-skills.ts",
    "src/dir-places.ts",
    "src/dirs-routes.ts",
    "src/directory-skills-routes.ts",
    "src/workspace-files-routes.ts",
  ],
  format: ["esm"],
  target: "node24",
  dts: !jsOnly,
  clean: jsOnly ? ["!**/*.d.ts"] : true,
  sourcemap: true,
});
