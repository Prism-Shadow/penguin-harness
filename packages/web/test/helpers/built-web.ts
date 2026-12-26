/**
 * The production build a test looks into: `packages/web/dist`, or the folder PENGUIN_WEB_DIST names,
 * such as the `web-dist` of a packed app. Without one a test says "skipped" (`it.skipIf`).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Not `new URL(…)`: under jsdom that is the page's URL class, which Node refuses.
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = process.env.PENGUIN_WEB_DIST ?? path.resolve(here, "..", "..", "dist");

export const BUILT_WEB = { dir, there: fs.existsSync(path.join(dir, "index.html")) };
