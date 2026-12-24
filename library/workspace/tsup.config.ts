import { defineConfig } from "tsup";
import { declarations } from "../../scripts/declarations.mjs";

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
    "src/account-drafts.ts",
    "src/join-text.ts",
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
  ...declarations(),
  sourcemap: true,
});
