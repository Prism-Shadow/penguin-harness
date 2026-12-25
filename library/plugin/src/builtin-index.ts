/**
 * Lightweight reader over the embedded builtin plugin index (`builtin-index.json`), kept separate
 * from `registry.ts` so callers like `library/sandbox` can read platform defaults without pulling
 * in remote registry fetching, mirror rules, or verification code.
 */
import {
  parsePluginIndex as parseCorePluginIndex,
  type IndexDocumentEntry,
} from "@prismshadow/penguin-core/plugin-index";
import builtinIndex from "./builtin-index.json" with { type: "json" };

/** Source label for entries shipped inside the build's embedded index. */
export const BUILTIN_REGISTRY_SOURCE = "builtin";

/**
 * The sandbox backends the embedded index declares as defaults for `platform`
 * (`sandboxDefaultFor`), in index order: what a server whose sandbox is turned on with no backend
 * offers to install. Only the embedded index answers.
 */
export function sandboxDefaultsFor(
  platform: string,
  entries: readonly Pick<IndexDocumentEntry, "name" | "sandboxDefaultFor">[] = parseCorePluginIndex(
    builtinIndex,
    BUILTIN_REGISTRY_SOURCE,
  ),
): string[] {
  return entries.filter((e) => e.sandboxDefaultFor?.includes(platform) === true).map((e) => e.name);
}
