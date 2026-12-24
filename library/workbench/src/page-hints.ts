/**
 * What the Agent that wrote a workbench's pages is told of them: the parts they make by hand that
 * the component kit has (library/ui-rules `pageHints`). Found once the load has been answered, so
 * nobody who opens the page waits for it, and kept beside the build it was found in. The page runs
 * as it is, whatever is found and whether or not anything could be.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { pageHints, readable, type ScanFile } from "@prismshadow/penguin-library-ui-rules";
import { BUILD_DIR } from "./compile.js";
import { UI_DIR } from "./source-host.js";
import type { WorkbenchFolder } from "./store.js";

/** Beside the compiled pages of a revision. */
const HINTS_FILE = "__hints__.json";

/** What the compiler's thread is asked after a build. */
export interface HintsJob {
  pages: ScanFile[];
  /** What the kit exports. */
  components: string[];
}

export const pagesOf = (source: Iterable<readonly [rel: string, body: Uint8Array]>): ScanFile[] =>
  [...source]
    .filter(([rel]) => rel.startsWith(`${UI_DIR}/`) && readable(rel))
    .map(([rel, body]) => ({ path: rel, text: Buffer.from(body).toString("utf8") }));

export const findHints = ({ pages, components }: HintsJob): string[] =>
  pageHints(pages, {
    from: "@prismshadow/penguin-kit",
    before: "@prismshadow/penguin-ui",
    components: new Set(components),
    slots: new Set(),
  });

const fileOf = (folder: WorkbenchFolder) =>
  path.join(folder.dir, BUILD_DIR, folder.revision, UI_DIR, HINTS_FILE);

/** Kept with the build; a folder that has gone meanwhile stays gone. */
export async function keepHints(folder: WorkbenchFolder, hints: string[]): Promise<void> {
  await fs.writeFile(fileOf(folder), JSON.stringify(hints)).catch(() => undefined);
}

/** Those found when this revision was built; undefined where nobody looked. */
export async function keptHints(folder: WorkbenchFolder): Promise<string[] | undefined> {
  try {
    const hints: unknown = JSON.parse(await fs.readFile(fileOf(folder), "utf8"));
    return Array.isArray(hints) ? hints.filter((hint) => typeof hint === "string") : undefined;
  } catch {
    return undefined;
  }
}
