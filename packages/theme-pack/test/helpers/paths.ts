/** Absolute paths the theme suites read from. */
import { fileURLToPath } from "node:url";

/** `packages/kit/`, which holds the themes. */
export const PACKAGE_DIR = fileURLToPath(new URL("../../../kit/", import.meta.url));
/** `packages/kit/src/`. */
export const SRC_DIR = fileURLToPath(new URL("../../../kit/src/", import.meta.url));
/** The monorepo root. */
export const REPO_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
/** `packages/web/`, whose index.html carries the inline copy of the boot script. */
export const WEB_DIR = fileURLToPath(new URL("../../../web/", import.meta.url));
