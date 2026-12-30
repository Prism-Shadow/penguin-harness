/**
 * The tables of packages in plugins/, as their builds write them: the generator each `build` runs,
 * over the package's own compiler options with its entry alone as the root (its tests are not part
 * of its table), into a temp table read by core's reader. Generated here rather than read from the
 * packages: those the server doesn't depend on are not built before its suite, and from the source
 * as it is a stale table can't pass.
 */
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { readPluginTable } from "@prismshadow/penguin-core";

const PLUGINS_DIR = fileURLToPath(new URL("../../../../plugins/", import.meta.url));
const GENERATOR = fileURLToPath(new URL("../../../../scripts/gen-ifaces.mjs", import.meta.url));

export type PluginTable = NonNullable<ReturnType<typeof readPluginTable>>;

/**
 * For the hook or test that calls {@link pluginTablesFromSource}: the generator is a TypeScript
 * program and runs once per package, tens of seconds for all of them on a macOS runner.
 */
export const PLUGIN_TABLES_TIMEOUT_MS = 120_000;

/**
 * The table of each of `dirs` (folders of plugins/), in their order. Two at a time: each is a
 * TypeScript program of its own, beside the suite's other workers.
 */
export async function pluginTablesFromSource(
  dirs: readonly string[],
): Promise<Map<string, PluginTable>> {
  const out = await mkdtemp(path.join(tmpdir(), "penguin-plugin-tables-"));
  const tables = new Map<string, PluginTable>();
  const generate = async (dir: string) => {
    const at = path.join(out, dir);
    await mkdir(at, { recursive: true });
    const tsconfig = path.join(at, "tsconfig.json");
    await writeFile(
      tsconfig,
      JSON.stringify({
        extends: path.join(PLUGINS_DIR, dir, "tsconfig.json"),
        include: [],
        files: [path.join(PLUGINS_DIR, dir, "src", "index.ts")],
      }),
    );
    await promisify(execFile)(process.execPath, [
      GENERATOR,
      "--project",
      tsconfig,
      "--out",
      path.join(at, "ifaces.json"),
    ]);
    tables.set(dir, readPluginTable(at)!);
  };
  try {
    const queue = [...dirs];
    const worker = async () => {
      for (let dir = queue.shift(); dir !== undefined; dir = queue.shift()) await generate(dir);
    };
    await Promise.all([worker(), worker()]);
    return new Map(dirs.map((dir) => [dir, tables.get(dir)!]));
  } finally {
    await rm(out, { recursive: true, force: true });
  }
}
