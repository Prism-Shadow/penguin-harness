/**
 * A plugin from elsewhere keeps every name it could import when it was written. It is compiled
 * against the app it runs in, so one name that is gone and the whole plugin is refused.
 *
 * shared-runtime-names.txt holds what the app offered in 0.2.23. A name goes from it only when the plugins that
 * may use it are given up on purpose; one that has nothing left to do stays, marked `@deprecated`.
 * React's own names are React's to keep.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { SHARED_RUNTIME_ENTRIES } from "../scripts/plugin-shared-runtime";
import { moduleExports } from "./helpers/module-exports";

const PACKAGES = path.resolve(import.meta.dirname, "../..");
const ENTRY: Record<string, string> = {
  "@prismshadow/penguin-ui": "ui/src/index.ts",
  "@prismshadow/penguin-core/kernel": "core/src/kernel/index.ts",
  "@prismshadow/penguin-web-plugin": "web-plugin/src/index.ts",
};

/** `# <module>: values` or `# <module>: types`, then the names under it. */
const promised = new Map(
  readFileSync(path.join(import.meta.dirname, "shared-runtime-names.txt"), "utf8")
    .split(/^# /m)
    .slice(1)
    .map((part) => {
      const [title, ...lines] = part.split("\n");
      return [title!, lines.join(" ").split(/\s+/).filter(Boolean)] as const;
    }),
);

it("a name a plugin could import is still there", () => {
  const modules = SHARED_RUNTIME_ENTRIES.map((entry) => entry.specifier).filter(
    (specifier) => !/^react(-dom)?(\/|$)/.test(specifier),
  );
  const offered = moduleExports(modules.map((name) => path.join(PACKAGES, ENTRY[name]!)));
  const gone = modules.flatMap((name, i) =>
    (["values", "types"] as const).flatMap((kind) => {
      const names = promised.get(`${name}: ${kind}`) ?? [];
      expect(names.length, `${name}: ${kind}`).toBeGreaterThan(10);
      return names
        .filter((each) => !offered[i]![kind].has(each))
        .map((each) => `${name}: ${each} (${kind})`);
    }),
  );
  expect(gone).toEqual([]);
}, 120_000);
