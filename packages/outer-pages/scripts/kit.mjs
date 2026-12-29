import path from "node:path";
import { fileURLToPath } from "node:url";

/** For esbuild's `alias`: the kit as its source, as the Web App takes it, so a change shows at once. */
export const KIT = {
  "@prismshadow/penguin-kit": path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../kit/src/index.ts",
  ),
};
