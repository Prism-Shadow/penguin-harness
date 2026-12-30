/** What belongs together on the canvas, and which of it an address means. */
import { world } from "./data";
import { ENGINE } from "./layers";
import { linksOf, reachOf } from "./lit";

export const links = linksOf(world.legends, {
  ...world.reach,
  [ENGINE]: reachOf(world.legends, ENGINE),
});

/** Of any place of the map: the nearest one that can be lit, or null. */
export function nearest(id: string): string | null {
  return (
    links.near(id) ??
    // A Skill stands in the tree with the plugin that brings it; a task is the engine at work.
    links.near(id.replace(/^extensions\/skills\//, "extensions/plugins/")) ??
    (id.startsWith("engine/task") ? ENGINE : null)
  );
}
