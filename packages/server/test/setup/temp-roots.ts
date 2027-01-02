/**
 * Runs before every test file: when the file ends, the temp roots handed out and not yet removed
 * go too — a scenario that never cleaned up, an app whose boot it expected to fail. Registered
 * here, before the file's own hooks, so it runs after them.
 *
 * Imports directly from `@prismshadow/penguin-testing` rather than `../helpers.js` so pure unit
 * tests never eagerly load `src/app.ts` / `HmrHost` / plugins. Tests that do import `helpers.ts`
 * register `docsSyncSettled` via `registerBeforeRemoveRoot(docsSyncSettled)` automatically.
 */
import { afterAll } from "vitest";
import { removeTempRoots } from "@prismshadow/penguin-testing/edges";

(globalThis as Record<symbol, unknown>)[Symbol.for("penguin.test.skipFsync")] = true;

afterAll(removeTempRoots);
