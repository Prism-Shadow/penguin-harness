/**
 * Who fills the slots of the module tree. A module names a slot as `<Module>.<slot>` in the
 * `contributes` of its decorator, whichever half of a plugin it stands in: server, CLI or web.
 */
import type { ModuleRecord } from "../../../references/src/types";
import type { SlotUse } from "../types";

/** What this reads of a module or a component. */
export type Contributor = Pick<ModuleRecord, "area" | "pkgSub" | "contributes">;

/** What a plugin says of itself (its card, its docs, what it needs), not what it adds. */
const ABOUT = new Set([
  "DocsModule.entries",
  "PluginLibraryModule.cards",
  "PluginLibraryModule.deps",
  "PluginLibraryModule.docs",
  "WebAppModule.serverModules",
]);

/** Every slot something is contributed to, in the order of their names. */
export function readSlots(contributors: readonly Contributor[]): SlotUse[] {
  const slots = new Map<string, SlotUse>();
  for (const { area, pkgSub, contributes } of contributors)
    for (const [slot, entries] of Object.entries(contributes)) {
      const count = Array.isArray(entries) ? entries.length : 0;
      if (count === 0 || ABOUT.has(slot)) continue;
      const use = slots.get(slot) ?? { slot, own: 0, plugins: {} };
      slots.set(slot, use);
      if (area === "plugin") use.plugins[pkgSub] = (use.plugins[pkgSub] ?? 0) + count;
      else use.own += count;
    }
  return [...slots.values()].sort((a, b) => (a.slot < b.slot ? -1 : 1));
}
